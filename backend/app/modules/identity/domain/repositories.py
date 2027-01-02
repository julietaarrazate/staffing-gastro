"""Puerto del repositorio de usuarios (arquitectura hexagonal).

Define el contrato que la capa de aplicación necesita. Las implementaciones
concretas (adaptadores) viven en la capa de infraestructura.
"""

from abc import ABC, abstractmethod
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import UUID

from app.modules.identity.domain.entities import (
    EmailVerificationToken,
    PasswordResetToken,
    RefreshSession,
    TermsAcceptance,
    TwoFactorChallenge,
    User,
    UserTwoFactor,
)
from app.modules.identity.domain.value_objects import AdminDemotion, UserRole, UserStatus


@dataclass
class UserCounts:
    """Conteos agregados de `users`, para el panel de admin.

    Existe para que el repositorio los calcule con `GROUP BY`/`SUM` en SQL
    (PRODUCTION_HARDENING.md, P5 de la auditoría) en vez de traer toda la
    tabla y contar en Python."""

    total: int
    workers: int
    employers: int
    admins: int
    active: int
    suspended: int
    verified: int


@dataclass(frozen=True)
class SignupOriginCount:
    """Cuántas altas de un rol llegaron por un origen (panel de admin)."""

    origin: str | None
    role: UserRole
    count: int


@dataclass(frozen=True)
class SignupCohortMember:
    """Una cuenta dada de alta en un período, para el embudo del panel de
    admin: su id y si ya confirmó el email."""

    user_id: UUID
    email_confirmed: bool


class UserRepository(ABC):
    """Puerto de persistencia para la entidad Usuario."""

    @abstractmethod
    async def add(self, user: User) -> User:
        """Persiste un nuevo usuario y lo devuelve."""

    @abstractmethod
    async def update(self, user: User) -> User:
        """Actualiza un usuario existente (rol, estado, verificación,
        contraseña) y lo devuelve."""

    @abstractmethod
    async def rehash_password(self, user_id: UUID, old_hash: str, new_hash: str) -> bool:
        """Cambia el hash de la contraseña por otro de la MISMA contraseña (otro
        costo), sólo si el guardado sigue siendo `old_hash`: un cambio de
        contraseña hecho mientras tanto no se pisa. No toca las sesiones.
        Devuelve si lo escribió."""

    @abstractmethod
    async def demote_admin(self, user_id: UUID, role: UserRole) -> AdminDemotion:
        """Le quita el rol de administrador a `user_id` y lo deja como `role`,
        sólo si queda otra administradora activa. La comprobación y el cambio
        van en una misma transacción, con las filas de las administradoras
        bloqueadas: dos admins que se degradan entre sí a la vez no pueden
        dejar el sistema sin ninguna."""

    @abstractmethod
    async def change_credentials(
        self,
        user: User,
        *,
        now: datetime,
        consuming_reset_token: UUID | None = None,
    ) -> bool:
        """Cambia la credencial de una cuenta y cierra todo lo abierto con la
        anterior, en UNA transacción: o queda todo o no queda nada.

        Escribe las columnas que el caso de uso cambió en `user` (la
        contraseña; al reclamar la cuenta, también «verificado») y revoca
        todas sus sesiones. Con `consuming_reset_token`, antes gasta ese token
        de recuperación —sólo si sigue sin usar y sin vencer, y exige que sea
        exactamente uno— y da por usados los demás tokens de recuperación de
        la cuenta.

        Cerrar todo sube la generación de sesiones de la cuenta en la misma
        transacción (ADR-0041); `user.session_generation` queda con la nueva.

        Devuelve `False`, sin haber escrito nada, si el token ya no servía
        (otro pedido lo gastó antes, o venció) o si la cuenta corrigió su
        dirección después de que se leyó `user` (`email_version` distinta):
        quien llama probó ser dueño de una dirección que ya no es la de la
        cuenta."""

    @abstractmethod
    async def get_by_id(self, user_id: UUID) -> User | None:
        """Busca un usuario por su id."""

    @abstractmethod
    async def reload(self, user_id: UUID) -> User | None:
        """El usuario como está AHORA en la base, aunque este mismo pedido ya
        lo haya leído antes (`get_by_id` puede devolver esa lectura). Para
        decidir después de que otro pedido pudo cambiarlo."""

    @abstractmethod
    async def change_unconfirmed_email(self, user: User, new_email: str) -> User:
        """Cambia la dirección de una cuenta que todavía no la confirmó y sube
        su `email_version`, en una sola escritura que sólo vale si la cuenta
        sigue sin confirmar y en la versión que se leyó. Devuelve la cuenta
        como quedó.

        `EmailAlreadyExistsError` si la dirección ya es de otra cuenta (también
        si otra alta ganó en el medio); `EmailAlreadyConfirmedError` si
        mientras tanto la cuenta se confirmó o ya se corrigió."""

    @abstractmethod
    async def confirm_email(self, user_id: UUID, email_version: int) -> bool:
        """Marca la cuenta como confirmada sólo si su dirección sigue siendo
        la de `email_version` (la del enlace). Devuelve si quedó confirmada
        por este pedido: `False` si la dirección cambió mientras tanto o si
        ya estaba confirmada."""

    @abstractmethod
    async def mark_confirmation_sent(self, user: User, when: datetime) -> None:
        """Anota que el mail de confirmación de esta cuenta salió, si todavía
        no estaba anotado (queda la primera vez). Deja `user` al día."""

    @abstractmethod
    async def mark_confirmation_reminder(self, user: User, number: int) -> None:
        """Anota que ya salió el recordatorio `number` (1 = el de los 3 días,
        2 = el de los 7). Nunca baja la cuenta. Deja `user` al día."""

    @abstractmethod
    async def claim_automatic_verification_reminder(
        self, user_id: UUID, *, number: int, when: datetime
    ) -> bool:
        """Anota el recordatorio de verificación `number` (1 o 2) sólo si la
        cuenta tiene exactamente el anterior. Devuelve si lo anotó: quien no
        lo anotó no manda nada."""

    @abstractmethod
    async def claim_manual_verification_reminder(
        self, user_id: UUID, *, when: datetime, not_since: datetime
    ) -> bool:
        """Anota un recordatorio pedido a mano sólo si el último fue hasta
        `not_since` (o no hubo ninguno). Devuelve si lo anotó."""

    @abstractmethod
    async def mark_confirmation_attempt_failed(self, user: User, when: datetime) -> None:
        """Anota que la pasada diaria intentó mandarle la confirmación a esta
        cuenta, había cupo y el proveedor no la aceptó: suma un fallo y deja
        la fecha del intento. Deja `user` al día."""

    @abstractmethod
    async def list_unconfirmed_never_mailed(
        self, *, limit: int, max_failed_attempts: int
    ) -> list[User]:
        """Cuentas activas de trabajador o comercio con el email sin
        confirmar, a las que el mail de confirmación nunca les salió (o no
        se sabe) y con menos de `max_failed_attempts` intentos fallidos.
        Primero las que nunca se intentaron, después las de intento más
        viejo; a igualdad, las cuentas más viejas."""

    @abstractmethod
    async def list_unconfirmed_due_reminder(
        self, *, number: int, sent_before: datetime, sent_since: datetime | None, limit: int
    ) -> list[User]:
        """Cuentas activas de trabajador o comercio con el email sin
        confirmar, con menos de `number` recordatorios, cuya confirmación
        salió hasta `sent_before` (y, si viene `sent_since`, después de esa
        fecha). Las más viejas primero."""

    @abstractmethod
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
        """Lista usuarios (más recientes primero).

        `attention_first`: arriba las cuentas a las que les falta confirmar el
        email (`User.awaits_email_confirmation`, las de `count_unconfirmed`),
        sin las marcadas de prueba ni las de `attention_exclude_emails`
        (invitadas y de «Ver como»); el resto del orden no cambia. Lo ordena
        la base, que es donde se pagina: «Personas» del panel.

        `test_account`: sólo las cuentas de prueba (`True`) o sólo las reales
        (`False`), filtro «De prueba» de «Personas» (ADR-0049).

        Para «Inactivos» del panel: `roles` acota a esos roles,
        `created_before` a las cuentas creadas antes de ese instante y
        `exclude_emails` saca las invitadas, las de «Ver como» y, con
        ellas, todas las marcadas de prueba (ADR-0049). (Quién tuvo
        actividad vive en otros módulos: lo filtra el caso de uso paginando,
        no con un `NOT IN` gigante.)

        `also_user_ids`: con `search`, suma a los que coinciden por nombre o
        email estos usuarios (los que el caso de uso encontró por otro dato,
        p. ej. el nombre del local); el resto de los filtros sigue valiendo.

        Filtros opcionales del buscador de "Personas" (panel de admin):
        `search` busca en nombre y email sin distinguir mayúsculas; `role`,
        `status` y `verified` filtran por igualdad.

        `limit=None` (default) trae todos: lo usa `AdminService.get_stats`,
        que necesita el total real para las métricas agregadas (P5 de
        `docs/audits/PERFORMANCE_REPORT.md`, fuera de alcance de R2.1). El endpoint
        `GET /admin/users` sí pagina, pasando `limit`/`offset` explícitos.
        """

    @abstractmethod
    async def get_by_email(self, email: str) -> User | None:
        """Busca un usuario por su email (case-insensitive)."""

    async def full_names_by_ids(self, user_ids: list[UUID]) -> dict[UUID, str]:
        """Los nombres de esas cuentas, por id. El adaptador real lo resuelve
        en una consulta; este valor por defecto sirve a los dobles de prueba."""
        names: dict[UUID, str] = {}
        for user_id in user_ids:
            user = await self.get_by_id(user_id)
            if user is not None:
                names[user_id] = user.full_name
        return names

    @abstractmethod
    async def exists_by_email(self, email: str) -> bool:
        """Indica si ya existe un usuario con ese email."""

    @abstractmethod
    async def count_signups_by_origin(
        self,
        *,
        start: datetime,
        end: datetime,
        exclude_emails: frozenset[str] = frozenset(),
    ) -> list[SignupOriginCount]:
        """Altas de trabajadores y comercios creadas en `[start, end)`,
        agrupadas por origen y rol (`User.signup_origin`; `None` = cuenta
        anterior a que se guardara). Las cuentas admin no cuentan, y
        `exclude_emails` saca las de prueba e invitadas."""

    @abstractmethod
    async def list_signup_cohort(
        self,
        *,
        role: UserRole,
        start: datetime,
        end: datetime,
        exclude_emails: frozenset[str] = frozenset(),
    ) -> list[SignupCohortMember]:
        """Las cuentas de ese rol dadas de alta en `[start, end)` (sin las de
        `exclude_emails`), con si confirmaron el email. Una consulta; es la
        base del embudo de «Métricas»."""

    @abstractmethod
    async def count_unconfirmed(self, *, exclude_emails: frozenset[str] = frozenset()) -> int:
        """Cuentas de trabajador o comercio, activas, con el email sin
        confirmar (las que insiste la pasada diaria de recordatorios)."""

    @abstractmethod
    async def count_stats(self, *, exclude_emails: frozenset[str] = frozenset()) -> UserCounts:
        """Conteos agregados por rol/estado/verificación, calculados en SQL.

        `exclude_emails` saca cuentas sintéticas (invitado/prueba) del conteo
        — sin esto, el panel de admin cuenta cuentas que no son usuarios
        reales como si lo fueran (auditoría 2026-08-15, F2)."""


class RefreshSessionRepository(ABC):
    """Puerto de persistencia para las sesiones de refresh token (R1.2, ADR-0002).

    Guardar una sesión (`add`, `rotate`, `use_rotation_grace`) lleva la
    generación de sesiones que vio quien validó la credencial (ADR-0041): se
    guarda sólo si la cuenta sigue en esa generación, comprobado en la misma
    transacción y con la fila de la cuenta tomada. Cerrar todas
    (`revoke_all_for_user`, `UserRepository.change_credentials`) sube la
    generación antes de revocar, así que entre un cierre y una sesión nueva
    siempre gana el cierre: o la sesión se guardó antes y el cierre la
    revoca, o no se guarda."""

    @abstractmethod
    async def add(self, session: RefreshSession, *, generation: int) -> bool:
        """Guarda una sesión de refresh nueva si la cuenta sigue en la
        generación `generation`. Devuelve False, sin guardar nada, si
        mientras tanto se cerraron todas sus sesiones. Si no guarda, hace
        rollback de toda la sesión de la base: no llamarlo con escrituras
        pendientes del mismo pedido."""

    @abstractmethod
    async def get_by_jti(self, jti: str) -> RefreshSession | None:
        """Busca una sesión por el `jti` del refresh token."""

    @abstractmethod
    async def revoke(self, jti: str) -> None:
        """Revoca la sesión identificada por `jti` (no-op si no existe o ya lo está)."""

    @abstractmethod
    async def supersede(self, jti: str, now: datetime, successor_jti: str) -> None:
        """Un ingreso del mismo navegador reemplazó la sesión `jti` por
        `successor_jti`: la revoca como una rotación (con su ventana de
        gracia), sólo si sigue viva. No-op si no existe o ya estaba revocada."""

    @abstractmethod
    async def rotate(
        self, jti: str, now: datetime, successor: RefreshSession, *, generation: int
    ) -> bool:
        """Revoca por rotación la sesión `jti` sólo si sigue viva y guarda
        `successor` como su reemplazo, todo en una transacción (UPDATE
        condicional): de dos pedidos con el mismo token gana uno. Devuelve
        True si la rotó este pedido; False si otro ya la había rotado o
        revocado, o si la cuenta ya no está en la generación `generation`
        (y entonces no guarda nada). Si no gana, hace rollback de
        toda la sesión de la base: no llamarlo con escrituras pendientes del
        mismo pedido (hoy sólo lo llama `/auth/refresh`, que no escribe antes)."""

    @abstractmethod
    async def use_rotation_grace(
        self,
        rotated: RefreshSession,
        now: datetime,
        successor: RefreshSession,
        *,
        generation: int,
    ) -> bool:
        """Usa la ventana de gracia de `rotated`, una sola vez y en una
        transacción: la marca usada sólo si sigue sin usar y dentro del plazo,
        revoca la sucesora que el cliente no recibió (`rotated.replaced_by`)
        sólo si seguía viva, y guarda `successor`. Devuelve False sin cambiar
        nada si alguna de las condiciones falla (ventana usada o vencida,
        sucesora ya revocada, cuenta en otra generación): es reuso. Igual que
        `rotate`, si falla hace rollback de toda la sesión de la base. Toma
        las filas en el mismo orden que `revoke_all_for_user` (la cuenta,
        la sucesora viva, la rotada) para no bloquearse con ella."""

    @abstractmethod
    async def revoke_all_for_user(
        self, user_id: UUID, *, if_generation: int | None = None
    ) -> int | None:
        """Revoca todas las sesiones activas de un usuario (reuso detectado =
        posible robo, contraseña nueva, suspensión). También les quita la
        gracia a las recién rotadas: después de esto el token viejo es robo.

        Sube la generación de sesiones de la cuenta en la misma transacción
        y devuelve la nueva. Con `if_generation`, cierra sólo si la cuenta
        sigue en esa generación: si otro pedido ya la cerró devuelve `None`
        sin tocar nada (lo que se abrió después del cierre no se vuelve a
        cerrar). También `None` si la cuenta no existe."""

    @abstractmethod
    async def list_active_for_user(self, user_id: UUID, now: datetime) -> list[RefreshSession]:
        """Las sesiones de la cuenta que siguen sirviendo (sin revocar ni
        vencer), de la más usada hace poco a la más vieja. Una por
        dispositivo: al renovarse, la fila anterior queda revocada."""

    @abstractmethod
    async def set_user_agent(self, jti: str, user_agent: str) -> None:
        """Anota desde qué navegador se abrió la sesión `jti`."""

    @abstractmethod
    async def user_agents_since(
        self, user_id: UUID, since: datetime, *, exclude_jti: str
    ) -> list[str]:
        """Los `User-Agent` distintos de las sesiones de la cuenta creadas
        desde `since`, vivas o ya cerradas, sin contar la sesión
        `exclude_jti`: desde qué dispositivos se entró hace poco."""

    @abstractmethod
    async def delete_expired_before(self, cutoff: datetime) -> int:
        """Borra las sesiones cuyo `expires_at` es anterior a `cutoff` y
        devuelve cuántas borró (retención: un refresh vencido ya no sirve,
        su JWT también venció)."""

    @abstractmethod
    async def user_ids_ended_by_revocation(
        self, user_ids: list[UUID], *, now: datetime, revoked_grace: timedelta
    ) -> set[UUID]:
        """De `user_ids`, los que se quedaron sin sesión por una revocación.
        Tienen que darse las tres cosas:

        1. No tienen ninguna sesión viva (sin vencer y sin revocar). Una
           revocada hace menos de `revoked_grace` también cuenta como viva:
           el alta de dos pasos y reclamar una cuenta con Google revocan y
           recién después guardan la sesión nueva, y el access token que
           salió con la revocada sigue sirviendo unos minutos.
        2. Tienen al menos una fila (la retención borra las vencidas hace
           más de una semana: sin filas no se sabe cómo terminó).
        3. Su fila más reciente (`created_at`) está revocada. Si la última
           sólo venció, la cuenta está inactiva, no cerrada: no entra. Ante
           un empate de fechas alcanza una sin revocar para que no entre."""


class PasswordResetTokenRepository(ABC):
    """Puerto de persistencia para los tokens de recuperación de contraseña."""

    @abstractmethod
    async def add(self, token: PasswordResetToken) -> PasswordResetToken:
        """Persiste un nuevo token y lo devuelve."""

    @abstractmethod
    async def get_by_token_hash(self, token_hash: str) -> PasswordResetToken | None:
        """Busca un token por su hash (nunca se busca por el valor en claro)."""

    @abstractmethod
    async def get_latest_unused_for_user(self, user_id: UUID) -> PasswordResetToken | None:
        """Devuelve el token sin usar más reciente del usuario, o None.

        Lo usa `IdentityService` para el rate-limit silencioso de reenvío
        (`PasswordResetToken.created_within`): la comparación de tiempos se
        hace en el dominio, no en la consulta SQL, por el mismo motivo que
        `subscription`/`shift` (SQLite en tests devuelve datetimes "naive")."""

    @abstractmethod
    async def list_latest_for_user(self, user_id: UUID, limit: int) -> list[PasswordResetToken]:
        """Los últimos `limit` tokens del usuario, usados o no, del más nuevo
        al más viejo. Para el tope diario de pedidos: las fechas se comparan
        en el dominio, como en `get_latest_unused_for_user`."""

    @abstractmethod
    async def tomar_turno(self, user_id: UUID) -> None:
        """Pone en fila los pedidos simultáneos de enlaces de una misma
        cuenta, igual que `EmailVerificationTokenRepository.tomar_turno`: el
        segundo espera acá hasta que el primero guarda el suyo (`add`) o
        suelta el turno."""

    @abstractmethod
    async def soltar_turno(self) -> None:
        """Suelta el turno si sigue tomado: el pedido terminó sin guardar un
        enlace. Después de `add` no hace nada."""

    @abstractmethod
    async def mark_used(self, token_id: UUID) -> None:
        """Marca el token como usado (no-op si no existe o ya lo estaba)."""

    @abstractmethod
    async def invalidate_all_unused_for_user(self, user_id: UUID) -> None:
        """Invalida (marca como usados) todos los tokens vigentes del usuario.

        Se llama tras un reset exitoso: un link de recuperación anterior que
        todavía no se usó no debe seguir sirviendo."""


class EmailVerificationTokenRepository(ABC):
    """Puerto de persistencia para los tokens de verificación de email
    (PRODUCTION_HARDENING.md). Mismo contrato que
    `PasswordResetTokenRepository`, para el flujo de confirmar la cuenta."""

    @abstractmethod
    async def add(self, token: EmailVerificationToken) -> EmailVerificationToken:
        """Persiste un nuevo token y lo devuelve."""

    @abstractmethod
    async def get_by_token_hash(self, token_hash: str) -> EmailVerificationToken | None:
        """Busca un token por su hash (nunca se busca por el valor en claro)."""

    @abstractmethod
    async def get_latest_unused_for_user(self, user_id: UUID) -> EmailVerificationToken | None:
        """Devuelve el token sin usar más reciente del usuario, o None
        (rate-limit silencioso de reenvío, mismo criterio que password reset)."""

    @abstractmethod
    async def list_latest_for_user(
        self, user_id: UUID, limit: int
    ) -> list[EmailVerificationToken]:
        """Los últimos `limit` enlaces del usuario, usados o no, del más nuevo
        al más viejo (tope por día de mails de confirmación)."""

    @abstractmethod
    async def tomar_turno(self, user_id: UUID) -> None:
        """Pone en fila los pedidos simultáneos de enlaces de una misma
        cuenta: el segundo espera acá hasta que el primero guarda el suyo
        (`add`) o suelta el turno. Sin esto los dos contaban los mismos
        enlaces y pasaban los dos el tope por día."""

    @abstractmethod
    async def soltar_turno(self) -> None:
        """Suelta el turno si sigue tomado: el pedido terminó sin guardar un
        enlace. Después de `add` no hace nada."""

    @abstractmethod
    async def mark_used(self, token_id: UUID) -> None:
        """Marca el token como usado (no-op si no existe o ya lo estaba)."""


class TermsAcceptanceRepository(ABC):
    """Puerto de persistencia de las aceptaciones de términos. Sólo agrega y
    lee: una constancia no se modifica."""

    @abstractmethod
    async def add(self, acceptance: TermsAcceptance) -> TermsAcceptance:
        """Guarda una aceptación y la devuelve con `accepted_at` resuelto."""

    @abstractmethod
    async def list_for_user(self, user_id: UUID) -> list[TermsAcceptance]:
        """Aceptaciones del usuario, la más reciente primero."""


class TwoFactorRepository(ABC):
    """Puerto de la verificación en dos pasos de cada cuenta (ADR-0023): el
    secreto TOTP cifrado y los códigos de recuperación (sólo sus hashes).

    Las operaciones de "un solo uso" son condicionales y atómicas en la base
    (`try_use_step`, `consume_recovery_code`): dos pedidos simultáneos con el
    mismo código no pueden pasar los dos."""

    @abstractmethod
    async def get(self, user_id: UUID) -> UserTwoFactor | None:
        """La verificación de la cuenta, o None si nunca empezó el alta."""

    @abstractmethod
    async def save_pending_secret(self, user_id: UUID, secret_encrypted: str) -> None:
        """Guarda un secreto nuevo sin confirmar (alta o cambio de celular).
        No toca el secreto vigente: ése sigue sirviendo hasta confirmar."""

    @abstractmethod
    async def activate_pending_secret(
        self,
        user_id: UUID,
        *,
        pending_secret_encrypted: str,
        step: int,
        now: datetime,
        session_generation: int,
    ) -> bool:
        """Pasa el secreto pendiente a vigente (si sigue siendo
        `pending_secret_encrypted`: otro alta en paralelo no se pisa), anota
        `step` como último paso usado y, si era la primera vez, `enabled_at`.
        Devuelve False si el pendiente ya no era ése, o si la cuenta ya no
        está en la generación de sesiones `session_generation` (ADR-0041):
        quien confirma lo hace con una sesión, y si se cerraron todas, esa
        sesión ya no alcanza. Se comprueba en la misma transacción."""

    @abstractmethod
    async def try_use_step(self, user_id: UUID, step: int) -> bool:
        """Anti-replay: guarda `step` como último paso usado sólo si es
        posterior al guardado. False si ya se usó (o uno posterior)."""

    @abstractmethod
    async def replace_recovery_codes(self, user_id: UUID, code_hashes: list[str]) -> None:
        """Borra los códigos de recuperación anteriores y guarda estos."""

    @abstractmethod
    async def consume_recovery_code(self, user_id: UUID, code_hash: str, now: datetime) -> bool:
        """Marca como usado el código con ese hash, si existe y no se usó."""

    @abstractmethod
    async def count_unused_recovery_codes(self, user_id: UUID) -> int:
        """Cuántos códigos de recuperación le quedan."""

    @abstractmethod
    async def delete(self, user_id: UUID) -> bool:
        """Borra la verificación y los códigos (plan B de soporte, ver
        `scripts/disable_two_factor.py`). False si no había nada."""


class TwoFactorChallengeRepository(ABC):
    """Puerto de los desafíos del login en dos pasos (ADR-0023)."""

    @abstractmethod
    async def add(self, challenge: TwoFactorChallenge) -> TwoFactorChallenge:
        """Guarda un desafío nuevo."""

    @abstractmethod
    async def get_by_token_hash(self, token_hash: str) -> TwoFactorChallenge | None:
        """Busca por el hash del token (nunca por el valor en claro)."""

    @abstractmethod
    async def record_failure(self, challenge_id: UUID) -> None:
        """Suma un código equivocado al desafío."""

    @abstractmethod
    async def try_consume(self, challenge_id: UUID, now: datetime) -> bool:
        """Lo marca como usado si todavía no lo estaba (un solo uso)."""

    @abstractmethod
    async def count_failures_since(self, user_id: UUID, since: datetime) -> int:
        """Códigos equivocados de la cuenta en desafíos creados desde `since`
        (tope por cuenta, además del de cada desafío)."""

    @abstractmethod
    async def delete_for_user(
        self, user_id: UUID, *, created_before: datetime | None = None
    ) -> int:
        """Borra los desafíos de la cuenta (todos, o los creados antes de
        `created_before`: ya no cuentan para el tope). Devuelve cuántos."""
