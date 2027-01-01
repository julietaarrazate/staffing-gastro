"""Los turnos en la exportación de datos y en la baja de una cuenta
(2026-12-19).

En la baja:

- **Quien trabaja:** sus turnos pasados siguen siendo del comercio. Se les
  saca lo que es de ella: por dónde venía en camino y desde dónde marcó la
  llegada y la salida. Las horas quedan (son la asistencia que vio el
  comercio).
- **Invitaciones (ADR-0046):** las que recibió o mandó se borran.
- **Comercio:** los turnos por los que no pasó nadie (borradores, o
  cancelados y no cubiertos sin postulaciones ni mensajes) se borran. Los
  demás siguen siendo historia de quien se postuló o trabajó: se les saca la
  dirección, el punto en el mapa y los textos libres, y quedan con el
  puesto, el horario y el pago.
"""

from typing import Any

from sqlalchemy import and_, delete, exists, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.application.infrastructure.models import ShiftApplicationModel
from app.modules.chat.infrastructure.models import ChatMessageModel
from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.identity.application.account_data import (
    AccountDataEraser,
    AccountDataSection,
    AccountDeletionBlockers,
    iso,
)
from app.modules.identity.domain.entities import User
from app.modules.identity.infrastructure.models import UserModel
from app.modules.review.infrastructure.models import ReviewModel
from app.modules.shift.domain.baja import BLOCKING_STATUSES, motivo_que_frena_la_baja
from app.modules.shift.domain.value_objects import ShiftStatus
from app.modules.shift.infrastructure.models import ShiftInvitationModel, ShiftModel
from app.modules.worker.infrastructure.models import WorkerProfileModel

_BLOCKING = [status.value for status in BLOCKING_STATUSES]


def _company_id_of(user: User):
    return (
        select(CompanyProfileModel.id)
        .where(CompanyProfileModel.user_id == user.id)
        .scalar_subquery()
    )


def _worker_id_of(user: User):
    return (
        select(WorkerProfileModel.id)
        .where(WorkerProfileModel.user_id == user.id)
        .scalar_subquery()
    )


def _turno(shift: ShiftModel) -> dict[str, Any]:
    return {
        "id": str(shift.id),
        "puesto": shift.position,
        "titulo": shift.title,
        "descripcion": shift.description,
        "empieza": iso(shift.start_at),
        "termina": iso(shift.end_at),
        "pago": str(shift.pay_amount),
        "pago_prorrateado": (
            str(shift.prorated_pay_amount) if shift.prorated_pay_amount is not None else None
        ),
        "moneda": shift.currency,
        "propinas": shift.tips,
        "comida": shift.meal,
        "vestimenta": shift.dress_code,
        "urgente": shift.urgent,
        "direccion": shift.address,
        "ciudad": shift.city,
        "evento": shift.event_name,
        "estado": shift.status,
        "llegada_marcada_el": iso(shift.check_in_at),
        "salida_marcada_el": iso(shift.check_out_at),
        # `None`: la marcó la persona, o nadie todavía.
        "salida_marcada_por": shift.check_out_by,
        "pagado_el": iso(shift.paid_at),
        "creado_el": iso(shift.created_at),
    }


class ShiftAccountData(AccountDataSection, AccountDataEraser, AccountDeletionBlockers):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # --- Exportar ---------------------------------------------------------

    async def export(self, user: User) -> dict[str, Any]:
        document: dict[str, Any] = {}
        published = (
            await self._session.execute(
                select(ShiftModel, UserModel.full_name)
                .outerjoin(
                    WorkerProfileModel, WorkerProfileModel.id == ShiftModel.worker_profile_id
                )
                .outerjoin(UserModel, UserModel.id == WorkerProfileModel.user_id)
                .where(ShiftModel.company_id == _company_id_of(user))
                .order_by(ShiftModel.start_at)
            )
        ).all()
        if published:
            document["turnos_publicados"] = [
                {
                    **_turno(shift),
                    "publicado_el": iso(shift.published_at),
                    # El nombre de quien lo tomó: lo que el comercio ya ve.
                    "persona_asignada": worker_name,
                }
                for shift, worker_name in published
            ]
        worked = (
            await self._session.execute(
                select(ShiftModel, CompanyProfileModel.name)
                .join(CompanyProfileModel, CompanyProfileModel.id == ShiftModel.company_id)
                .where(ShiftModel.worker_profile_id == _worker_id_of(user))
                .order_by(ShiftModel.start_at)
            )
        ).all()
        if worked:
            document["turnos_tomados"] = [
                {
                    **_turno(shift),
                    # El nombre del comercio: lo que quien trabaja ya ve.
                    "comercio": company_name,
                    "confirmado_el": iso(shift.confirmed_at),
                    "llegada_a_tiempo": shift.arrival_on_time,
                    "cobro_confirmado_el": iso(shift.worker_confirmed_paid_at),
                    "aviso_de_no_cobro_el": iso(shift.worker_reported_unpaid_at),
                }
                for shift, company_name in worked
            ]
        received = (
            await self._session.execute(
                select(ShiftInvitationModel, CompanyProfileModel.name, ShiftModel.position)
                .join(CompanyProfileModel, CompanyProfileModel.id == ShiftInvitationModel.company_id)
                .join(ShiftModel, ShiftModel.id == ShiftInvitationModel.shift_id)
                .where(ShiftInvitationModel.worker_profile_id == _worker_id_of(user))
                .order_by(ShiftInvitationModel.created_at)
            )
        ).all()
        if received:
            document["invitaciones_recibidas"] = [
                {
                    "turno": str(invitacion.shift_id),
                    "comercio": company_name,
                    "puesto": position,
                    "estado": invitacion.status,
                    "recibida_el": iso(invitacion.created_at),
                    "vencia_el": iso(invitacion.expires_at),
                    "respondida_el": iso(invitacion.responded_at),
                }
                for invitacion, company_name, position in received
            ]
        sent = (
            await self._session.execute(
                select(ShiftInvitationModel, UserModel.full_name)
                .join(
                    WorkerProfileModel,
                    WorkerProfileModel.id == ShiftInvitationModel.worker_profile_id,
                )
                .join(UserModel, UserModel.id == WorkerProfileModel.user_id)
                .where(ShiftInvitationModel.company_id == _company_id_of(user))
                .order_by(ShiftInvitationModel.created_at)
            )
        ).all()
        if sent:
            document["invitaciones_enviadas"] = [
                {
                    "turno": str(invitacion.shift_id),
                    # El nombre de la persona invitada: lo que el comercio ya ve.
                    "persona": worker_name,
                    "estado": invitacion.status,
                    "enviada_el": iso(invitacion.created_at),
                    "vencia_el": iso(invitacion.expires_at),
                    "respondida_el": iso(invitacion.responded_at),
                }
                for invitacion, worker_name in sent
            ]
        return document

    # --- Qué frena la baja ------------------------------------------------

    async def _count(self, *conditions) -> int:
        result = await self._session.execute(
            select(func.count()).select_from(ShiftModel).where(*conditions)
        )
        return int(result.scalar_one())

    async def reason_for(self, user: User) -> str | None:
        return motivo_que_frena_la_baja(
            como_trabajador=await self._count(
                ShiftModel.worker_profile_id == _worker_id_of(user),
                ShiftModel.status.in_(_BLOCKING),
            ),
            como_comercio=await self._count(
                ShiftModel.company_id == _company_id_of(user),
                ShiftModel.status.in_(_BLOCKING),
            ),
            como_comercio_sin_pagar=await self._count(
                ShiftModel.company_id == _company_id_of(user),
                ShiftModel.worker_profile_id.is_not(None),
                ShiftModel.paid_at.is_(None),
                or_(
                    ShiftModel.status == ShiftStatus.FINALIZADO.value,
                    # «No cobré» sin resolver: ni el comercio marcó el pago (la
                    # condición de arriba) ni la persona dijo después que cobró.
                    and_(
                        ShiftModel.worker_reported_unpaid_at.is_not(None),
                        ShiftModel.worker_confirmed_paid_at.is_(None),
                    ),
                ),
            ),
        )

    # --- Baja ---------------------------------------------------------------

    async def erase(self, user: User) -> None:
        # Invitaciones (ADR-0046): las recibidas y las mandadas se borran
        # enteras. No son historia de nadie más: lo que quedó es el turno.
        await self._session.execute(
            delete(ShiftInvitationModel)
            .where(
                or_(
                    ShiftInvitationModel.worker_profile_id == _worker_id_of(user),
                    ShiftInvitationModel.company_id == _company_id_of(user),
                )
            )
            .execution_options(synchronize_session=False)
        )
        await self._session.execute(
            update(ShiftModel)
            .where(ShiftModel.worker_profile_id == _worker_id_of(user))
            .values(
                en_route_latitude=None,
                en_route_longitude=None,
                check_in_latitude=None,
                check_in_longitude=None,
                check_out_latitude=None,
                check_out_longitude=None,
            )
            .execution_options(synchronize_session=False)
        )
        own = ShiftModel.company_id == _company_id_of(user)
        # Sin rastro de otra persona: nadie lo tuvo, nadie se postuló, nadie
        # escribió ni dejó una reseña.
        await self._session.execute(
            delete(ShiftModel)
            .where(
                own,
                ShiftModel.worker_profile_id.is_(None),
                ShiftModel.last_no_show_worker_profile_id.is_(None),
                ShiftModel.first_assigned_at.is_(None),
                ~exists().where(ShiftApplicationModel.shift_id == ShiftModel.id),
                ~exists().where(ChatMessageModel.shift_id == ShiftModel.id),
                ~exists().where(ReviewModel.shift_id == ShiftModel.id),
            )
            .execution_options(synchronize_session=False)
        )
        await self._session.execute(
            update(ShiftModel)
            .where(own)
            .values(
                title=None,
                description=None,
                dress_code=None,
                address=None,
                latitude=None,
                longitude=None,
                location_id=None,
                event_name=None,
            )
            .execution_options(synchronize_session=False)
        )
