"""Adaptador de persistencia: implementación SQLAlchemy de los repos de identity."""

from collections.abc import Sequence
from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy import ColumnElement, and_, case, delete, desc, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.dml import Update

from app.core.row_state import changed_since_read

from app.modules.identity.domain.entities import (
    REFRESH_ROTATION_GRACE,
    EmailVerificationToken,
    PasswordResetToken,
    RefreshSession,
    TermsAcceptance,
    User,
)
from app.modules.identity.domain.exceptions import (
    EmailAlreadyConfirmedError,
    EmailAlreadyExistsError,
)
from app.modules.identity.domain.repositories import (
    EmailVerificationTokenRepository,
    PasswordResetTokenRepository,
    RefreshSessionRepository,
    SignupCohortMember,
    SignupOriginCount,
    TermsAcceptanceRepository,
    UserCounts,
    UserRepository,
)
from app.modules.identity.domain.value_objects import (
    AdminDemotion,
    TermsAcceptanceChannel,
    UserRole,
    UserStatus,
)
from app.modules.identity.infrastructure.cuentas_de_prueba import fuera_de_los_numeros
from app.modules.identity.infrastructure.generation import generation_is_current
from app.modules.identity.infrastructure.models import (
    EmailVerificationTokenModel,
    PasswordResetTokenModel,
    RefreshSessionModel,
    TermsAcceptanceModel,
    UserModel,
)


def _user_values(user: User) -> dict:
    """Las columnas que escribe `update` (el resto no cambia después del alta)."""
    return {
        "role": user.role.value,
        "status": user.status.value,
        "is_verified": user.is_verified,
        "full_name": user.full_name,
        "hashed_password": user.hashed_password,
        "is_test_account": user.is_test_account,
    }


def _is_email_taken(exc: IntegrityError) -> bool:
    """Si la violación es la del email único de `users` (`ix_users_email` en
    Postgres; SQLite nombra la columna). Cualquier otra no se traduce."""
    detail = str(exc.orig).lower()
    return "ix_users_email" in detail or "users.email" in detail


def _revoke_all_statements(user_id: UUID, now: datetime) -> tuple[Update, Update]:
    """Los dos `UPDATE` que revocan todas las sesiones de una cuenta, sin
    confirmar. Los corre `_close_all_sessions`, después de subir la
    generación de la cuenta."""
    return (
        update(RefreshSessionModel)
        .where(
            RefreshSessionModel.user_id == user_id,
            RefreshSessionModel.revoked_at.is_(None),
        )
        .values(revoked_at=now)
        .execution_options(synchronize_session=False),
        # Las rotadas dentro del plazo pierden la gracia: tras una contraseña
        # nueva, una suspensión o un robo, el token de hace unos segundos
        # tampoco sirve. Las más viejas ya no la tienen; quedan como están.
        update(RefreshSessionModel)
        .where(
            RefreshSessionModel.user_id == user_id,
            RefreshSessionModel.rotated_at >= now - REFRESH_ROTATION_GRACE,
        )
        .values(rotated_at=None)
        .execution_options(synchronize_session=False),
    )


async def _close_all_sessions(
    db: AsyncSession, user_id: UUID, now: datetime, *, if_generation: int | None = None
) -> int | None:
    """Cierra todas las sesiones de una cuenta, sin confirmar: sube su
    generación y revoca las filas. Devuelve la generación nueva, o `None` sin
    haber escrito nada si la cuenta no existe o (con `if_generation`) ya no
    está en esa generación.

    El orden importa (ADR-0041): primero la fila de la cuenta. Quien está
    guardando una sesión la tiene tomada (`generation_is_current`), así que
    este cierre espera a que confirme y la revoca; y quien llegue después de
    este cierre encuentra la generación cambiada y no guarda."""
    bump = update(UserModel).where(UserModel.id == user_id)
    if if_generation is not None:
        bump = bump.where(UserModel.session_generation == if_generation)
    bumped = await db.execute(
        bump.values(session_generation=UserModel.session_generation + 1).execution_options(
            synchronize_session=False
        )
    )
    if (bumped.rowcount or 0) != 1:
        return None
    for statement in _revoke_all_statements(user_id, now):
        await db.execute(statement)
    current = await db.execute(
        select(UserModel.session_generation).where(UserModel.id == user_id)
    )
    return int(current.scalar_one())


def _to_entity(model: UserModel) -> User:
    """Mapea un modelo ORM a la entidad de dominio."""
    user = User(
        id=model.id,
        email=model.email,
        hashed_password=model.hashed_password,
        full_name=model.full_name,
        role=UserRole(model.role),
        status=UserStatus(model.status),
        is_verified=model.is_verified,
        birth_date=model.birth_date,
        signup_origin=model.signup_origin,
        session_generation=model.session_generation,
        confirmation_sent_at=model.confirmation_sent_at,
        confirmation_reminders=model.confirmation_reminders,
        confirmation_failed_attempts=model.confirmation_failed_attempts,
        email_version=model.email_version,
        is_test_account=model.is_test_account,
        verification_reminders=model.verification_reminders,
        verification_reminded_at=model.verification_reminded_at,
        created_at=model.created_at,
        updated_at=model.updated_at,
    )
    user.persisted_state = _user_values(user)
    return user


def _awaits_email_confirmation() -> ColumnElement[bool]:
    """`User.awaits_email_confirmation`, escrita para la base: cuenta de
    persona (no admin), activa y con el email sin confirmar."""
    return and_(
        UserModel.is_verified.is_(False),
        UserModel.status == UserStatus.ACTIVE.value,
        UserModel.role.in_((UserRole.WORKER.value, UserRole.EMPLOYER.value)),
    )


class SqlAlchemyUserRepository(UserRepository):
    """Implementación del puerto UserRepository sobre SQLAlchemy async."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, user: User) -> User:
        model = UserModel(
            id=user.id,
            email=user.email,
            hashed_password=user.hashed_password,
            full_name=user.full_name,
            role=user.role.value,
            status=user.status.value,
            is_verified=user.is_verified,
            birth_date=user.birth_date,
            signup_origin=user.signup_origin,
            is_test_account=user.is_test_account,
        )
        self._session.add(model)
        try:
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            # Dos altas a la vez con el mismo email pasan las dos el chequeo
            # previo y chocan acá, contra el índice único. Es el mismo caso
            # que el email repetido de siempre, no un error del servidor.
            if _is_email_taken(exc):
                raise EmailAlreadyExistsError(user.email) from exc
            raise
        await self._session.refresh(model)
        return _to_entity(model)

    async def change_credentials(
        self,
        user: User,
        *,
        now: datetime,
        consuming_reset_token: UUID | None = None,
    ) -> bool:
        try:
            if consuming_reset_token is not None:
                # Gasta el token sólo si nadie lo gastó antes. En Postgres, un
                # segundo pedido con el mismo token espera acá a que el
                # primero confirme y entonces ya no encuentra la fila.
                spent = await self._session.execute(
                    update(PasswordResetTokenModel)
                    .where(
                        PasswordResetTokenModel.id == consuming_reset_token,
                        PasswordResetTokenModel.user_id == user.id,
                        PasswordResetTokenModel.used_at.is_(None),
                        PasswordResetTokenModel.expires_at > now,
                    )
                    .values(used_at=now)
                    .execution_options(synchronize_session=False)
                )
                if spent.rowcount != 1:
                    await self._session.rollback()
                    return False
                await self._session.execute(
                    update(PasswordResetTokenModel)
                    .where(
                        PasswordResetTokenModel.user_id == user.id,
                        PasswordResetTokenModel.used_at.is_(None),
                    )
                    .values(used_at=now)
                    .execution_options(synchronize_session=False)
                )
            changes = changed_since_read(user.persisted_state, _user_values(user))
            # Quien llama probó ser dueño de la dirección que leyó: el enlace
            # de recuperación salió a ella, o Google la verificó. Si la cuenta
            # la corrigió entre esa lectura y esta escritura
            # (`change_unconfirmed_email` sube `email_version`), la prueba es
            # de una casilla que ya no es la de la cuenta. No se escribe nada:
            # ni la contraseña, ni la confirmación, ni el gasto del enlace, ni
            # el cierre de sesiones.
            still_theirs = await self._session.execute(
                update(UserModel)
                .where(UserModel.id == user.id)
                .where(UserModel.email_version == user.email_version)
                .values(**(changes or {"email_version": user.email_version}))
                .execution_options(synchronize_session=False)
            )
            if still_theirs.rowcount != 1:
                await self._session.rollback()
                return False
            generation = await _close_all_sessions(self._session, user.id, now)
            if generation is None:
                raise ValueError("El usuario no existe")
            await self._session.commit()
        except BaseException:
            await self._session.rollback()
            raise
        user.persisted_state = _user_values(user)
        user.session_generation = generation
        return True

    async def get_by_id(self, user_id: UUID) -> User | None:
        model = await self._session.get(UserModel, user_id)
        return _to_entity(model) if model else None

    async def reload(self, user_id: UUID) -> User | None:
        model = await self._session.get(UserModel, user_id, populate_existing=True)
        return _to_entity(model) if model else None

    async def get_by_email(self, email: str) -> User | None:
        stmt = select(UserModel).where(func.lower(UserModel.email) == email.lower())
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return _to_entity(model) if model else None

    async def full_names_by_ids(self, user_ids: list[UUID]) -> dict[UUID, str]:
        if not user_ids:
            return {}
        rows = await self._session.execute(
            select(UserModel.id, UserModel.full_name).where(UserModel.id.in_(user_ids))
        )
        return {user_id: full_name for user_id, full_name in rows.all()}

    async def exists_by_email(self, email: str) -> bool:
        stmt = select(UserModel.id).where(func.lower(UserModel.email) == email.lower())
        result = await self._session.execute(stmt)
        return result.first() is not None

    async def rehash_password(self, user_id: UUID, old_hash: str, new_hash: str) -> bool:
        result = await self._session.execute(
            update(UserModel)
            .where(UserModel.id == user_id, UserModel.hashed_password == old_hash)
            .values(hashed_password=new_hash)
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()
        return bool(result.rowcount)

    async def demote_admin(self, user_id: UUID, role: UserRole) -> AdminDemotion:
        # Las filas de todas las admins, en un orden fijo y bloqueadas: la
        # segunda de dos degradaciones simultáneas espera a la primera, vuelve
        # a leer y ve que ya no queda otra. (SQLite, el de las pruebas, ignora
        # el bloqueo.)
        admins = (
            (
                await self._session.execute(
                    select(UserModel)
                    .where(UserModel.role == UserRole.ADMIN.value)
                    .order_by(UserModel.id)
                    .with_for_update()
                    .execution_options(populate_existing=True)
                )
            )
            .scalars()
            .all()
        )
        target = next((a for a in admins if a.id == user_id), None)
        if target is None:
            await self._session.rollback()
            return AdminDemotion.NOT_ADMIN
        if not any(a.id != user_id and a.status == UserStatus.ACTIVE.value for a in admins):
            await self._session.rollback()
            return AdminDemotion.LAST_ADMIN
        target.role = role.value
        await self._session.commit()
        return AdminDemotion.DONE

    async def update(self, user: User) -> User:
        """Escribe sólo las columnas que el caso de uso cambió desde que leyó
        al usuario (`User.persisted_state`): `UPDATE users SET <esas> WHERE
        id = …`. Antes reescribía rol, estado, verificado, nombre y
        contraseña desde la copia leída, y cambiarse el nombre mientras la
        admin suspendía la cuenta deshacía la suspensión (CON-13). Cada caso
        de uso escribe columnas distintas (nombre, contraseña, estado, rol,
        verificado), así que no hace falta versión: lo de los dos queda.
        Devuelve el usuario como quedó en la base."""
        changes = changed_since_read(user.persisted_state, _user_values(user))
        if changes:
            await self._session.execute(
                update(UserModel)
                .where(UserModel.id == user.id)
                .values(**changes)
                .execution_options(synchronize_session=False)
            )
        await self._session.commit()
        # Lo que escribió pasa a ser lo leído: si el caso de uso vuelve a
        # guardar la misma entidad, no reescribe estos cambios.
        user.persisted_state = _user_values(user)
        model = await self._session.get(UserModel, user.id, populate_existing=True)
        if model is None:
            raise ValueError("El usuario no existe")
        return _to_entity(model)

    async def change_unconfirmed_email(self, user: User, new_email: str) -> User:
        try:
            result = await self._session.execute(
                update(UserModel)
                .where(UserModel.id == user.id)
                .where(UserModel.is_verified.is_(False))
                .where(UserModel.email_version == user.email_version)
                .values(
                    email=new_email,
                    email_version=UserModel.email_version + 1,
                    # Los rechazos del proveedor eran de la dirección
                    # anterior. Si el mail a la nueva no sale ahora, el
                    # reintento automático (`list_unconfirmed_never_mailed`)
                    # tiene que volver a probarla, y no darla por perdida.
                    confirmation_failed_attempts=0,
                    confirmation_last_attempt_at=None,
                )
                .execution_options(synchronize_session=False)
            )
            await self._session.commit()
        except IntegrityError as exc:
            await self._session.rollback()
            # Otra cuenta se quedó con esa dirección entre el chequeo previo
            # y esta escritura: el mismo caso que el email repetido del alta.
            if _is_email_taken(exc):
                raise EmailAlreadyExistsError(new_email) from exc
            raise
        if result.rowcount != 1:
            # Se confirmó o se corrigió mientras tanto: no se pisa.
            raise EmailAlreadyConfirmedError()
        model = await self._session.get(UserModel, user.id, populate_existing=True)
        if model is None:
            raise ValueError("El usuario no existe")
        return _to_entity(model)

    async def confirm_email(self, user_id: UUID, email_version: int) -> bool:
        result = await self._session.execute(
            update(UserModel)
            .where(UserModel.id == user_id)
            .where(UserModel.is_verified.is_(False))
            .where(UserModel.email_version == email_version)
            .values(is_verified=True)
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()
        return result.rowcount == 1

    async def mark_confirmation_sent(self, user: User, when: datetime) -> None:
        await self._session.execute(
            update(UserModel)
            .where(UserModel.id == user.id)
            .where(UserModel.confirmation_sent_at.is_(None))
            .values(confirmation_sent_at=when)
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()
        if user.confirmation_sent_at is None:
            user.confirmation_sent_at = when

    async def mark_confirmation_reminder(self, user: User, number: int) -> None:
        await self._session.execute(
            update(UserModel)
            .where(UserModel.id == user.id)
            .where(UserModel.confirmation_reminders < number)
            .values(confirmation_reminders=number)
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()
        user.confirmation_reminders = max(user.confirmation_reminders, number)

    async def claim_automatic_verification_reminder(
        self, user_id: UUID, *, number: int, when: datetime
    ) -> bool:
        result = await self._session.execute(
            update(UserModel)
            .where(UserModel.id == user_id)
            .where(UserModel.verification_reminders == number - 1)
            .values(verification_reminders=number, verification_reminded_at=when)
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()
        return (result.rowcount or 0) == 1

    async def claim_manual_verification_reminder(
        self, user_id: UUID, *, when: datetime, not_since: datetime
    ) -> bool:
        # El `WHERE` es el que decide: dos toques a la vez no pasan los dos.
        result = await self._session.execute(
            update(UserModel)
            .where(UserModel.id == user_id)
            .where(
                or_(
                    UserModel.verification_reminded_at.is_(None),
                    UserModel.verification_reminded_at <= not_since,
                )
            )
            .values(
                verification_reminders=UserModel.verification_reminders + 1,
                verification_reminded_at=when,
            )
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()
        return (result.rowcount or 0) == 1

    async def mark_confirmation_attempt_failed(self, user: User, when: datetime) -> None:
        await self._session.execute(
            update(UserModel)
            .where(UserModel.id == user.id)
            .values(
                confirmation_failed_attempts=UserModel.confirmation_failed_attempts + 1,
                confirmation_last_attempt_at=when,
            )
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()
        user.confirmation_failed_attempts += 1

    def _unconfirmed(self):
        """Cuentas a las que tiene sentido insistirles: de persona (no
        admin), activas y con el email sin confirmar."""
        return select(UserModel).where(_awaits_email_confirmation())

    async def list_unconfirmed_never_mailed(
        self, *, limit: int, max_failed_attempts: int
    ) -> list[User]:
        stmt = (
            self._unconfirmed()
            .where(
                UserModel.confirmation_sent_at.is_(None),
                UserModel.confirmation_failed_attempts < max_failed_attempts,
            )
            # Nunca intentadas primero; después, la de intento más viejo: una
            # dirección que el proveedor rechaza pasa al final de la fila y
            # no les saca el lugar a las demás.
            .order_by(
                UserModel.confirmation_last_attempt_at.asc().nulls_first(),
                UserModel.created_at,
                UserModel.id,
            )
            .limit(limit)
        )
        result = await self._session.execute(stmt.execution_options(populate_existing=True))
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_unconfirmed_due_reminder(
        self, *, number: int, sent_before: datetime, sent_since: datetime | None, limit: int
    ) -> list[User]:
        stmt = self._unconfirmed().where(
            UserModel.confirmation_sent_at.is_not(None),
            UserModel.confirmation_sent_at <= sent_before,
            UserModel.confirmation_reminders < number,
        )
        if sent_since is not None:
            stmt = stmt.where(UserModel.confirmation_sent_at > sent_since)
        stmt = stmt.order_by(UserModel.confirmation_sent_at, UserModel.id).limit(limit)
        result = await self._session.execute(stmt.execution_options(populate_existing=True))
        return [_to_entity(m) for m in result.scalars().all()]

    async def list_all(
        self,
        *,
        limit: int | None = None,
        offset: int = 0,
        search: str | None = None,
        role: UserRole | None = None,
        status: UserStatus | None = None,
        verified: bool | None = None,
        also_user_ids: Sequence[UUID] = (),
        roles: Sequence[UserRole] | None = None,
        created_before: datetime | None = None,
        exclude_emails: frozenset[str] = frozenset(),
        test_account: bool | None = None,
        attention_first: bool = False,
        attention_exclude_emails: frozenset[str] = frozenset(),
    ) -> list[User]:
        order = [desc(UserModel.created_at), UserModel.id]
        if attention_first:
            # Primero a quien le falta confirmar el email, sin las de prueba:
            # las mismas cuentas que `count_unconfirmed` con esas direcciones
            # excluidas. Adentro de cada grupo, el orden de siempre.
            needs_attention = and_(
                _awaits_email_confirmation(),
                ~fuera_de_los_numeros(attention_exclude_emails),
            )
            order.insert(0, case((needs_attention, 0), else_=1))
        stmt = select(UserModel).order_by(*order).offset(offset)
        if search:
            # `%` y `_` del texto se escapan: son comodines de LIKE.
            escaped = search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            pattern = f"%{escaped.lower()}%"
            matches = [
                func.lower(UserModel.full_name).like(pattern, escape="\\"),
                func.lower(UserModel.email).like(pattern, escape="\\"),
            ]
            if also_user_ids:
                matches.append(UserModel.id.in_(list(also_user_ids)))
            stmt = stmt.where(or_(*matches))
        if role is not None:
            stmt = stmt.where(UserModel.role == role.value)
        if status is not None:
            stmt = stmt.where(UserModel.status == status.value)
        if verified is not None:
            stmt = stmt.where(UserModel.is_verified.is_(verified))
            if not verified and status is None:
                # Una cuenta eliminada queda «sin confirmar» (la dirección que
                # le queda no es de nadie), pero no es alguien a quien le falte
                # confirmar el mail.
                stmt = stmt.where(UserModel.status != UserStatus.DELETED.value)
        if roles is not None:
            stmt = stmt.where(UserModel.role.in_([r.value for r in roles]))
        if created_before is not None:
            stmt = stmt.where(UserModel.created_at < created_before)
        if test_account is not None:
            stmt = stmt.where(UserModel.is_test_account.is_(test_account))
        if exclude_emails:
            stmt = stmt.where(~fuera_de_los_numeros(exclude_emails))
        if limit is not None:
            stmt = stmt.limit(limit)
        result = await self._session.execute(stmt)
        return [_to_entity(model) for model in result.scalars().all()]

    async def count_signups_by_origin(
        self,
        *,
        start: datetime,
        end: datetime,
        exclude_emails: frozenset[str] = frozenset(),
    ) -> list[SignupOriginCount]:
        stmt = (
            select(UserModel.signup_origin, UserModel.role, func.count())
            .where(
                UserModel.created_at >= start,
                UserModel.created_at < end,
                UserModel.role.in_((UserRole.WORKER.value, UserRole.EMPLOYER.value)),
            )
            .group_by(UserModel.signup_origin, UserModel.role)
        )
        if exclude_emails:
            stmt = stmt.where(~fuera_de_los_numeros(exclude_emails))
        rows = (await self._session.execute(stmt)).all()
        return [
            SignupOriginCount(origin=origin, role=UserRole(role), count=count)
            for origin, role, count in rows
        ]

    async def list_signup_cohort(
        self,
        *,
        role: UserRole,
        start: datetime,
        end: datetime,
        exclude_emails: frozenset[str] = frozenset(),
    ) -> list[SignupCohortMember]:
        stmt = select(UserModel.id, UserModel.is_verified).where(
            UserModel.created_at >= start,
            UserModel.created_at < end,
            UserModel.role == role.value,
        )
        if exclude_emails:
            stmt = stmt.where(~fuera_de_los_numeros(exclude_emails))
        rows = (await self._session.execute(stmt)).all()
        return [SignupCohortMember(user_id=uid, email_confirmed=bool(ok)) for uid, ok in rows]

    async def count_unconfirmed(self, *, exclude_emails: frozenset[str] = frozenset()) -> int:
        unconfirmed = self._unconfirmed()
        if exclude_emails:
            unconfirmed = unconfirmed.where(~fuera_de_los_numeros(exclude_emails))
        stmt = select(func.count()).select_from(unconfirmed.subquery())
        return (await self._session.execute(stmt)).scalar_one()

    async def count_stats(self, *, exclude_emails: frozenset[str] = frozenset()) -> UserCounts:
        # Una sola query con SUM/CASE en vez de traer toda la tabla y contar
        # en Python (P5, PRODUCTION_HARDENING.md) — portable SQLite/Postgres.
        stmt = select(
            func.count().label("total"),
            func.sum(case((UserModel.role == UserRole.WORKER.value, 1), else_=0)).label(
                "workers"
            ),
            func.sum(case((UserModel.role == UserRole.EMPLOYER.value, 1), else_=0)).label(
                "employers"
            ),
            func.sum(case((UserModel.role == UserRole.ADMIN.value, 1), else_=0)).label(
                "admins"
            ),
            func.sum(case((UserModel.status == UserStatus.ACTIVE.value, 1), else_=0)).label(
                "active"
            ),
            func.sum(
                case((UserModel.status == UserStatus.SUSPENDED.value, 1), else_=0)
            ).label("suspended"),
            func.sum(case((UserModel.is_verified.is_(True), 1), else_=0)).label("verified"),
        )
        if exclude_emails:
            stmt = stmt.where(~fuera_de_los_numeros(exclude_emails))
        row = (await self._session.execute(stmt)).one()
        return UserCounts(
            total=row.total or 0,
            workers=row.workers or 0,
            employers=row.employers or 0,
            admins=row.admins or 0,
            active=row.active or 0,
            suspended=row.suspended or 0,
            verified=row.verified or 0,
        )


def _session_to_entity(model: RefreshSessionModel) -> RefreshSession:
    """Mapea un modelo ORM de sesión de refresh a la entidad de dominio."""
    return RefreshSession(
        id=model.id,
        user_id=model.user_id,
        jti=model.jti,
        expires_at=model.expires_at,
        revoked_at=model.revoked_at,
        created_at=model.created_at,
        rotated_at=model.rotated_at,
        replaced_by=model.replaced_by,
        user_agent=model.user_agent,
        started_at=model.started_at,
    )


def _session_to_model(session: RefreshSession) -> RefreshSessionModel:
    """Fila nueva para una sesión de refresh recién emitida."""
    return RefreshSessionModel(
        id=session.id,
        user_id=session.user_id,
        jti=session.jti,
        expires_at=session.expires_at,
        revoked_at=session.revoked_at,
        user_agent=session.user_agent,
        started_at=session.started_at,
    )


class SqlAlchemyRefreshSessionRepository(RefreshSessionRepository):
    """Implementación del puerto RefreshSessionRepository sobre SQLAlchemy async."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, session: RefreshSession, *, generation: int) -> bool:
        if not await generation_is_current(self._session, session.user_id, generation):
            await self._session.rollback()
            return False
        self._session.add(_session_to_model(session))
        await self._session.commit()
        return True

    async def get_by_jti(self, jti: str) -> RefreshSession | None:
        # `populate_existing`: la fila puede haber cambiado desde otra conexión
        # después de una lectura anterior en esta misma sesión (la rotación
        # que perdió la carrera vuelve a leer, ver `IdentityService.refresh`).
        stmt = (
            select(RefreshSessionModel)
            .where(RefreshSessionModel.jti == jti)
            .execution_options(populate_existing=True)
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return _session_to_entity(model) if model else None

    async def revoke(self, jti: str) -> None:
        await self._session.execute(
            update(RefreshSessionModel)
            .where(RefreshSessionModel.jti == jti, RefreshSessionModel.revoked_at.is_(None))
            .values(revoked_at=datetime.now(timezone.utc))
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()

    async def supersede(self, jti: str, now: datetime, successor_jti: str) -> None:
        await self._session.execute(
            update(RefreshSessionModel)
            .where(RefreshSessionModel.jti == jti, RefreshSessionModel.revoked_at.is_(None))
            .values(revoked_at=now, rotated_at=now, replaced_by=successor_jti)
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()

    async def rotate(
        self, jti: str, now: datetime, successor: RefreshSession, *, generation: int
    ) -> bool:
        # La cuenta primero, y con su fila tomada: si se cerraron todas sus
        # sesiones desde que se validó el token, no hay sucesora (ADR-0041).
        if not await generation_is_current(self._session, successor.user_id, generation):
            await self._session.rollback()
            return False
        # Leer y después escribir dejaba ganar a los dos pedidos (CON-03): la
        # condición va en el mismo UPDATE y la base decide quién llegó primero.
        # La sucesora se guarda en la misma transacción: quien vea la rotación
        # ve también la fila de `replaced_by`.
        result = await self._session.execute(
            update(RefreshSessionModel)
            .where(RefreshSessionModel.jti == jti, RefreshSessionModel.revoked_at.is_(None))
            .values(revoked_at=now, rotated_at=now, replaced_by=successor.jti)
            .execution_options(synchronize_session=False)
        )
        if (result.rowcount or 0) != 1:
            await self._session.rollback()
            return False
        self._session.add(_session_to_model(successor))
        await self._session.commit()
        return True

    async def use_rotation_grace(
        self,
        rotated: RefreshSession,
        now: datetime,
        successor: RefreshSession,
        *,
        generation: int,
    ) -> bool:
        # Orden de las filas: la cuenta, la sucesora (viva) y después la
        # rotada, el mismo que usa `revoke_all_for_user` (la cuenta, las vivas
        # y después las rotadas). En el orden inverso las dos se bloqueaban
        # entre sí en Postgres (revisión de seguridad del 2026-11-19).
        if not await generation_is_current(self._session, successor.user_id, generation):
            await self._session.rollback()
            return False
        #
        # La sucesora que el cliente no recibió deja de servir. Si ya no
        # estaba viva (salió con ella, contraseña nueva, la rotó), no hay
        # gracia.
        revoked = await self._session.execute(
            update(RefreshSessionModel)
            .where(
                RefreshSessionModel.jti == rotated.replaced_by,
                RefreshSessionModel.revoked_at.is_(None),
            )
            .values(revoked_at=now)
            .execution_options(synchronize_session=False)
        )
        # Una sola vez: la ventana se marca usada borrando `rotated_at`, con la
        # condición en el mismo UPDATE (de dos pedidos con el token viejo, uno
        # solo la usa: el segundo espera la fila de la sucesora y la encuentra
        # ya revocada).
        claimed = None
        if (revoked.rowcount or 0) == 1:
            claimed = await self._session.execute(
                update(RefreshSessionModel)
                .where(
                    RefreshSessionModel.jti == rotated.jti,
                    RefreshSessionModel.replaced_by == rotated.replaced_by,
                    RefreshSessionModel.rotated_at >= now - REFRESH_ROTATION_GRACE,
                )
                .values(rotated_at=None, replaced_by=successor.jti)
                .execution_options(synchronize_session=False)
            )
        if claimed is None or (claimed.rowcount or 0) != 1:
            await self._session.rollback()
            return False
        self._session.add(_session_to_model(successor))
        await self._session.commit()
        return True

    async def revoke_all_for_user(
        self, user_id: UUID, *, if_generation: int | None = None
    ) -> int | None:
        generation = await _close_all_sessions(
            self._session, user_id, datetime.now(timezone.utc), if_generation=if_generation
        )
        if generation is None:
            await self._session.rollback()
            return None
        await self._session.commit()
        return generation

    async def list_active_for_user(self, user_id: UUID, now: datetime) -> list[RefreshSession]:
        stmt = (
            select(RefreshSessionModel)
            .where(
                RefreshSessionModel.user_id == user_id,
                RefreshSessionModel.revoked_at.is_(None),
                RefreshSessionModel.expires_at > now,
            )
            .order_by(RefreshSessionModel.created_at.desc())
            .execution_options(populate_existing=True)
        )
        result = await self._session.execute(stmt)
        return [_session_to_entity(model) for model in result.scalars()]

    async def set_user_agent(self, jti: str, user_agent: str) -> None:
        await self._session.execute(
            update(RefreshSessionModel)
            .where(RefreshSessionModel.jti == jti)
            .values(user_agent=user_agent)
            .execution_options(synchronize_session=False)
        )
        await self._session.commit()

    async def user_agents_since(
        self, user_id: UUID, since: datetime, *, exclude_jti: str
    ) -> list[str]:
        stmt = (
            select(RefreshSessionModel.user_agent)
            .where(
                RefreshSessionModel.user_id == user_id,
                RefreshSessionModel.jti != exclude_jti,
                RefreshSessionModel.user_agent.is_not(None),
                RefreshSessionModel.created_at >= since,
            )
            .distinct()
        )
        result = await self._session.execute(stmt)
        return [user_agent for (user_agent,) in result]

    async def delete_expired_before(self, cutoff: datetime) -> int:
        result = await self._session.execute(
            delete(RefreshSessionModel).where(RefreshSessionModel.expires_at < cutoff)
        )
        await self._session.commit()
        return result.rowcount or 0

    async def user_ids_ended_by_revocation(
        self, user_ids: list[UUID], *, now: datetime, revoked_grace: timedelta
    ) -> set[UUID]:
        if not user_ids:
            return set()
        alive = and_(
            RefreshSessionModel.expires_at > now,
            or_(
                RefreshSessionModel.revoked_at.is_(None),
                RefreshSessionModel.revoked_at > now - revoked_grace,
            ),
        )
        # Una fila por cuenta que tenga sesiones: si le queda alguna viva,
        # cuándo se creó la última, y cuándo la última sin revocar.
        stmt = (
            select(
                RefreshSessionModel.user_id,
                func.max(case((alive, 1), else_=0)),
                func.max(RefreshSessionModel.created_at),
                func.max(
                    case(
                        (RefreshSessionModel.revoked_at.is_(None), RefreshSessionModel.created_at)
                    )
                ),
            )
            .where(RefreshSessionModel.user_id.in_(user_ids))
            .group_by(RefreshSessionModel.user_id)
        )
        ended: set[UUID] = set()
        for user_id, has_alive, latest, latest_unrevoked in await self._session.execute(stmt):
            if has_alive:
                continue
            # La más reciente está revocada: no hay ninguna sin revocar, o
            # todas las que quedan sin revocar son anteriores a la última.
            if latest_unrevoked is None or latest_unrevoked < latest:
                ended.add(user_id)
        return ended


def _reset_token_to_entity(model: PasswordResetTokenModel) -> PasswordResetToken:
    """Mapea un modelo ORM de token de reset a la entidad de dominio."""
    return PasswordResetToken(
        id=model.id,
        user_id=model.user_id,
        token_hash=model.token_hash,
        expires_at=model.expires_at,
        used_at=model.used_at,
        created_at=model.created_at,
        email_version=model.email_version,
    )


class _TurnoPorCuenta:
    """La fila de los pedidos de enlaces de una misma cuenta (`tomar_turno` y
    `soltar_turno` de los dos repositorios de enlaces: recuperación y
    confirmación). Los dos toman la misma fila, la de la cuenta."""

    _session: AsyncSession

    async def tomar_turno(self, user_id: UUID) -> None:
        # La fila de la cuenta, tomada hasta el `commit` de `add` o el
        # `rollback` de `soltar_turno`. Deja pasar a quien sólo la referencia
        # por clave foránea (un aviso, un enlace nuevo); quien la modifica o
        # la toma `FOR SHARE` (guardar una sesión al ingresar) espera a que
        # el turno termine. Por eso adentro del turno no va nada lento: el
        # mail sale después de soltarlo.
        # (SQLite, el de las pruebas, ignora el bloqueo.)
        await self._session.execute(
            select(UserModel.id).where(UserModel.id == user_id).with_for_update(key_share=True)
        )

    async def soltar_turno(self) -> None:
        await self._session.rollback()


class SqlAlchemyPasswordResetTokenRepository(_TurnoPorCuenta, PasswordResetTokenRepository):
    """Implementación del puerto PasswordResetTokenRepository sobre SQLAlchemy async."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, token: PasswordResetToken) -> PasswordResetToken:
        model = PasswordResetTokenModel(
            id=token.id,
            user_id=token.user_id,
            token_hash=token.token_hash,
            expires_at=token.expires_at,
            used_at=token.used_at,
            email_version=token.email_version,
        )
        self._session.add(model)
        await self._session.commit()
        await self._session.refresh(model)
        return _reset_token_to_entity(model)

    async def get_by_token_hash(self, token_hash: str) -> PasswordResetToken | None:
        stmt = select(PasswordResetTokenModel).where(
            PasswordResetTokenModel.token_hash == token_hash
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return _reset_token_to_entity(model) if model else None

    async def get_latest_unused_for_user(self, user_id: UUID) -> PasswordResetToken | None:
        stmt = (
            select(PasswordResetTokenModel)
            .where(
                PasswordResetTokenModel.user_id == user_id,
                PasswordResetTokenModel.used_at.is_(None),
            )
            .order_by(desc(PasswordResetTokenModel.created_at))
            .limit(1)
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return _reset_token_to_entity(model) if model else None

    async def list_latest_for_user(self, user_id: UUID, limit: int) -> list[PasswordResetToken]:
        stmt = (
            select(PasswordResetTokenModel)
            .where(PasswordResetTokenModel.user_id == user_id)
            .order_by(desc(PasswordResetTokenModel.created_at))
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return [_reset_token_to_entity(model) for model in result.scalars()]

    async def mark_used(self, token_id: UUID) -> None:
        model = await self._session.get(PasswordResetTokenModel, token_id)
        if model is not None and model.used_at is None:
            model.used_at = datetime.now(timezone.utc)
            await self._session.commit()

    async def invalidate_all_unused_for_user(self, user_id: UUID) -> None:
        stmt = select(PasswordResetTokenModel).where(
            PasswordResetTokenModel.user_id == user_id,
            PasswordResetTokenModel.used_at.is_(None),
        )
        result = await self._session.execute(stmt)
        now = datetime.now(timezone.utc)
        for model in result.scalars().all():
            model.used_at = now
        await self._session.commit()


def _verification_token_to_entity(
    model: EmailVerificationTokenModel,
) -> EmailVerificationToken:
    return EmailVerificationToken(
        id=model.id,
        user_id=model.user_id,
        token_hash=model.token_hash,
        expires_at=model.expires_at,
        used_at=model.used_at,
        created_at=model.created_at,
        email_version=model.email_version,
    )


class SqlAlchemyEmailVerificationTokenRepository(
    _TurnoPorCuenta, EmailVerificationTokenRepository
):
    """Implementación del puerto EmailVerificationTokenRepository sobre SQLAlchemy async."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, token: EmailVerificationToken) -> EmailVerificationToken:
        model = EmailVerificationTokenModel(
            id=token.id,
            user_id=token.user_id,
            token_hash=token.token_hash,
            expires_at=token.expires_at,
            used_at=token.used_at,
            email_version=token.email_version,
        )
        self._session.add(model)
        await self._session.commit()
        await self._session.refresh(model)
        return _verification_token_to_entity(model)

    async def get_by_token_hash(self, token_hash: str) -> EmailVerificationToken | None:
        stmt = select(EmailVerificationTokenModel).where(
            EmailVerificationTokenModel.token_hash == token_hash
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return _verification_token_to_entity(model) if model else None

    async def get_latest_unused_for_user(
        self, user_id: UUID
    ) -> EmailVerificationToken | None:
        stmt = (
            select(EmailVerificationTokenModel)
            .where(
                EmailVerificationTokenModel.user_id == user_id,
                EmailVerificationTokenModel.used_at.is_(None),
            )
            .order_by(desc(EmailVerificationTokenModel.created_at))
            .limit(1)
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return _verification_token_to_entity(model) if model else None

    async def list_latest_for_user(
        self, user_id: UUID, limit: int
    ) -> list[EmailVerificationToken]:
        stmt = (
            select(EmailVerificationTokenModel)
            .where(EmailVerificationTokenModel.user_id == user_id)
            .order_by(desc(EmailVerificationTokenModel.created_at))
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return [_verification_token_to_entity(model) for model in result.scalars()]

    async def mark_used(self, token_id: UUID) -> None:
        model = await self._session.get(EmailVerificationTokenModel, token_id)
        if model is not None and model.used_at is None:
            model.used_at = datetime.now(timezone.utc)
            await self._session.commit()


def _acceptance_to_entity(model: TermsAcceptanceModel) -> TermsAcceptance:
    return TermsAcceptance(
        id=model.id,
        user_id=model.user_id,
        version=model.version,
        channel=TermsAcceptanceChannel(model.channel),
        accepted_at=model.accepted_at,
    )


class SqlAlchemyTermsAcceptanceRepository(TermsAcceptanceRepository):
    """Implementación del puerto TermsAcceptanceRepository sobre SQLAlchemy async."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, acceptance: TermsAcceptance) -> TermsAcceptance:
        model = TermsAcceptanceModel(
            id=acceptance.id,
            user_id=acceptance.user_id,
            version=acceptance.version,
            channel=acceptance.channel.value,
        )
        self._session.add(model)
        await self._session.commit()
        await self._session.refresh(model)
        return _acceptance_to_entity(model)

    async def list_for_user(self, user_id: UUID) -> list[TermsAcceptance]:
        result = await self._session.execute(
            select(TermsAcceptanceModel)
            .where(TermsAcceptanceModel.user_id == user_id)
            .order_by(desc(TermsAcceptanceModel.accepted_at))
        )
        return [_acceptance_to_entity(m) for m in result.scalars().all()]
