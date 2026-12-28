"""Llegada avisada sin ubicación (ADR-0061): los casos de uso.

La llegada se marca con la ubicación del teléfono. Cuando el teléfono no logra
ubicarse, la persona avisa que llegó y el comercio lo confirma con un toque.
El aviso solo no es una llegada.

Vive en un mixin de `ShiftService` (como `problemas.py`): usa sus
repositorios y sus avisos, y no agrega dependencias.
"""

import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from uuid import UUID

from app.core.dt import naive as _naive
from app.core.tz import format_duracion, format_inicio_art, to_art
from app.modules.notification.domain.admin_alerts import AdminAlert, AdminAlertKind
from app.modules.notification.domain.value_objects import NotificationType
from app.modules.shift.application.scheduler_signal import notify_scheduler
from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.exceptions import InvalidShiftTransitionError
from app.modules.shift.domain.mensajes import SIN_LLEGADA_EN_REVISION
from app.modules.shift.domain.punctuality import ESPERA_MINIMA_ANTES_DE_REVISAR

logger = logging.getLogger("app.business")


@dataclass(frozen=True)
class LlegadaEnRevision:
    """Un aviso de llegada que el comercio no contestó, como lo necesita la
    administración para resolverlo: el turno, las dos partes y cuántas veces
    esa persona ya avisó sin ubicación."""

    shift: Shift
    company_name: str | None
    company_user_id: UUID | None
    worker_name: str | None
    worker_user_id: UUID | None
    worker_arrival_reports: int


def _hora(moment: datetime) -> str:
    return f"{to_art(moment):%H:%M}"


class LlegadaAvisadaMixin:
    async def report_arrival(self, worker_profile_id: UUID, shift_id: UUID) -> Shift:
        """«Avisar que llegué»: el teléfono de la persona no pudo ubicarse. El
        comercio se entera en el momento y lo confirma desde su panel. Un
        reintento no manda otro aviso."""
        shift = await self._get_assigned_to(worker_profile_id, shift_id)
        ahora = datetime.now(timezone.utc)
        if not shift.report_arrival(ahora):
            return shift
        updated = await self._shifts.update(shift)
        await self._workers.record_arrival_report(worker_profile_id)
        logger.info(
            "shift.arrival_reported",
            extra={"shift_id": str(updated.id), "worker_profile_id": str(worker_profile_id)},
        )
        nombre = await self._worker_name(worker_profile_id) or "La persona asignada"
        turno = updated.title or updated.position.label
        await self._notify_company(
            updated.company_id,
            NotificationType.ARRIVAL_REPORTED,
            f"{nombre} avisó que llegó",
            (
                f"{turno}, {self._cuando(updated, ahora)}. Su teléfono no pudo "
                "ubicarse: confirmalo desde tu panel."
            ),
            link=f"/shifts?turno={updated.id}",
        )
        # Plazo nuevo: el recordatorio al comercio.
        notify_scheduler()
        return updated

    async def confirm_reported_arrival(self, company_id: UUID, shift_id: UUID) -> Shift:
        """«Sí, llegó»: el comercio confirma el aviso. La llegada queda con la
        hora en que la persona avisó."""
        shift = await self._get_owned(company_id, shift_id)
        return await self._confirmar_llegada_avisada(shift)

    async def _confirmar_llegada_avisada(self, shift: Shift, *, por_oido: bool = False) -> Shift:
        worker_profile_id = shift.worker_profile_id
        shift.confirm_reported_arrival()
        updated = await self._shifts.update(shift)
        if worker_profile_id is not None and updated.check_in_at is not None:
            quien = "Oído confirmó" if por_oido else "El local confirmó"
            await self._notify_worker(
                worker_profile_id,
                NotificationType.ARRIVAL_REPORT_ANSWERED,
                f"{quien} tu llegada",
                (
                    f"{await self._shift_name_with_company(updated)}: quedó registrada "
                    f"a las {_hora(updated.check_in_at)}, la hora en que avisaste."
                ),
                link=f"/my-shifts?turno={updated.id}",
            )
        # Plazo nuevo: el aviso de marcar la salida (ADR-0053).
        notify_scheduler()
        return updated

    async def decline_reported_arrival(self, company_id: UUID, shift_id: UUID) -> Shift:
        """«Todavía no llegó»: el comercio dice que quien avisó no está. A
        nadie se le cuenta una ausencia por esto.

        Con tiempo por delante, el turno sigue como antes del aviso. Sin
        tiempo (cerca o pasada la hora de la ausencia automática, o ya en
        revisión) el aviso queda con la respuesta del comercio y decide la
        administración: ver `Shift.decline_reported_arrival`."""
        shift = await self._get_owned(company_id, shift_id)
        worker_profile_id = shift.worker_profile_id
        ya_en_revision = shift.arrival_in_review
        if shift.arrival_report_pending and shift.arrival_declined_at is not None:
            # Ya lo había dicho: un segundo toque no vuelve a avisarle a nadie.
            return shift
        borrado = shift.decline_reported_arrival()
        updated = await self._shifts.update(shift)
        if borrado:
            if worker_profile_id is not None:
                await self._notify_worker(
                    worker_profile_id,
                    NotificationType.ARRIVAL_REPORT_ANSWERED,
                    "El local todavía no te vio",
                    (
                        f"{await self._shift_name_with_company(updated)}: avisaste que "
                        "llegaste y el local dijo que todavía no. Cuando estés adentro, "
                        "marcá tu llegada o avisá de nuevo: tenés "
                        f"{format_duracion(ESPERA_MINIMA_ANTES_DE_REVISAR)}."
                    ),
                    link=f"/my-shifts?turno={updated.id}",
                )
            # Vuelven a correr los plazos de siempre (recordatorios y ausencia).
            notify_scheduler()
            return updated
        logger.info(
            "shift.arrival_declined_to_review",
            extra={"shift_id": str(updated.id), "already_in_review": ya_en_revision},
        )
        if worker_profile_id is not None:
            await self._notify_worker(
                worker_profile_id,
                NotificationType.ARRIVAL_REPORT_ANSWERED,
                "El local dijo que todavía no te vio",
                (
                    f"{await self._shift_name_with_company(updated)}: avisaste que "
                    "llegaste y el local dijo que todavía no. Lo revisa el equipo de "
                    "Oído y no te cuenta como ausencia. Si estás en el local, hablá "
                    "con quien te recibe o escribinos desde Soporte."
                ),
                link=f"/my-shifts?turno={updated.id}",
            )
        if not ya_en_revision:
            await self._avisar_revision_a_la_administracion(updated, comercio_dijo_que_no=True)
            # El cierre solo de la revisión es un plazo nuevo para el reloj.
            notify_scheduler()
        return updated

    async def send_arrival_report_reminder(self, shift_id: UUID) -> Shift:
        """Recordatorio al comercio que no contestó el aviso de llegada. Lo
        dispara el scheduler, una sola vez."""
        shift = await self.get_shift(shift_id)
        if (
            not shift.arrival_report_pending
            or shift.arrival_report_reminder_sent_at is not None
            or shift.arrival_reported_at is None
        ):
            return shift
        shift.arrival_report_reminder_sent_at = datetime.now(timezone.utc)
        updated = await self._shifts.update(shift)
        assert updated.arrival_reported_at is not None
        nombre = await self._worker_name(updated.worker_profile_id) or "La persona asignada"
        turno = f"\"{updated.title or updated.position.label}\""
        await self._notify_company(
            updated.company_id,
            NotificationType.ARRIVAL_REPORTED,
            f"¿Llegó {nombre}?",
            (
                f"Avisó que llegó a las {_hora(updated.arrival_reported_at)} y todavía "
                f"no lo confirmaste. Tocá «Sí, llegó» en el turno {turno}, o "
                "«Todavía no llegó» desde «Más»."
            ),
            link=f"/shifts?turno={updated.id}",
        )
        return updated

    async def send_arrival_to_review(self, shift_id: UUID) -> Shift:
        """El comercio no contestó y llegó la hora de la ausencia automática:
        el turno pasa a revisión de la administración. A quien avisó no se le
        cuenta nada. Lo dispara el scheduler."""
        shift = await self.get_shift(shift_id)
        if not shift.send_arrival_to_review():
            return shift
        updated = await self._shifts.update(shift)
        logger.info("shift.arrival_in_review", extra={"shift_id": str(updated.id)})
        nombre = await self._worker_name(updated.worker_profile_id) or "La persona asignada"
        turno = updated.title or updated.position.label
        if updated.worker_profile_id is not None:
            await self._notify_worker(
                updated.worker_profile_id,
                NotificationType.ARRIVAL_REPORT_ANSWERED,
                "Estamos revisando tu llegada",
                (
                    f"{await self._shift_name_with_company(updated)}: el local no "
                    "confirmó tu aviso de llegada. Lo revisa el equipo de Oído y no "
                    "te cuenta como ausencia."
                ),
                link=f"/my-shifts?turno={updated.id}",
            )
        await self._notify_company(
            updated.company_id,
            NotificationType.ARRIVAL_REPORTED,
            f"Falta confirmar si {nombre} llegó",
            (
                f"Avisó que llegó a \"{turno}\" y no lo confirmaste. Tocá «Sí, llegó» "
                "o «Todavía no llegó» en el turno. Mientras tanto lo revisa el "
                "equipo de Oído."
            ),
            link=f"/shifts?turno={updated.id}",
        )
        await self._avisar_revision_a_la_administracion(updated, comercio_dijo_que_no=False)
        return updated

    async def _avisar_revision_a_la_administracion(
        self, shift: Shift, *, comercio_dijo_que_no: bool
    ) -> None:
        """El aviso a la administración de que una llegada avisada espera su
        decisión, con lo que hizo el comercio: no contestó, o dijo que no."""
        if self._admin_alerts is None:
            return
        comercio = await self._companies.get_by_id(shift.company_id)
        local = comercio.name if comercio is not None and comercio.name else "un comercio"
        turno = shift.title or shift.position.label
        fecha = format_inicio_art(shift.start_at, datetime.now(timezone.utc))
        que_hizo = (
            "el comercio dijo que todavía no había llegado"
            if comercio_dijo_que_no
            else "el comercio no contestó"
        )
        await self._admin_alerts.send(
            AdminAlert(
                kind=AdminAlertKind.PROBLEMA_EN_TURNO,
                title="Una llegada avisada quedó sin confirmar",
                message=(
                    f"{turno} en {local}, {fecha}. La persona avisó que llegó sin "
                    f"ubicación y {que_hizo}. Falta que digas si llegó."
                ),
                link="/admin/problemas",
            )
        )

    async def list_arrivals_in_review(self) -> list[LlegadaEnRevision]:
        """Los avisos de llegada en revisión, con las dos partes, del más
        viejo al más nuevo, para la pantalla de la administración."""
        en_revision: list[LlegadaEnRevision] = []
        for shift in await self._shifts.list_with_arrival_in_review():
            comercio = await self._companies.get_by_id(shift.company_id)
            perfil = (
                await self._workers.get_by_id(shift.worker_profile_id)
                if shift.worker_profile_id is not None
                else None
            )
            en_revision.append(
                LlegadaEnRevision(
                    shift=shift,
                    company_name=comercio.name if comercio is not None else None,
                    company_user_id=comercio.user_id if comercio is not None else None,
                    worker_name=await self._worker_name(shift.worker_profile_id),
                    worker_user_id=perfil.user_id if perfil is not None else None,
                    worker_arrival_reports=perfil.arrival_reports if perfil is not None else 0,
                )
            )
        return en_revision

    async def resolve_arrival_review(self, shift_id: UUID, *, arrived: bool) -> Shift:
        """La administración dice qué pasó con un aviso en revisión: llegó (la
        llegada queda con la hora del aviso, como si lo confirmara el
        comercio) o no se presentó (la ausencia de siempre, con sus efectos)."""
        shift = await self.get_shift(shift_id)
        if not shift.arrival_in_review:
            raise InvalidShiftTransitionError(SIN_LLEGADA_EN_REVISION)
        if arrived:
            return await self._confirmar_llegada_avisada(shift, por_oido=True)
        return await self.mark_no_show(shift.company_id, shift.id, _trigger="review")

    async def close_unresolved_arrival(self, shift_id: UUID) -> Shift:
        """Nadie resolvió el aviso en revisión dentro del plazo: el turno se
        cierra solo, sin efectos para ninguna de las dos partes (ADR-0053: nada
        queda esperando para siempre). Ni ausencia para la persona ni
        cancelación tardía para el comercio. Lo dispara el scheduler."""
        shift = await self.get_shift(shift_id)
        cierra = shift.arrival_review_closes_at
        ahora = datetime.now(timezone.utc)
        if cierra is None or _naive(ahora) < _naive(cierra):
            raise InvalidShiftTransitionError(SIN_LLEGADA_EN_REVISION)
        worker_profile_id = shift.worker_profile_id
        shift.cancel(ahora)
        updated = await self._shifts.update(shift)
        logger.info("shift.arrival_review_expired", extra={"shift_id": str(updated.id)})
        await self._reject_pending_applicants(updated.id)
        turno = f"\"{updated.title or updated.position.label}\""
        if worker_profile_id is not None:
            await self._notify_worker(
                worker_profile_id,
                NotificationType.ARRIVAL_REPORT_ANSWERED,
                "El turno se cerró sin confirmar tu llegada",
                (
                    f"{await self._shift_name_with_company(updated)}: nadie confirmó "
                    "tu aviso de llegada y el turno se cerró. No te cuenta como "
                    "ausencia ni como cancelación. Si lo trabajaste, escribinos "
                    "desde Soporte."
                ),
                link=f"/my-shifts?turno={updated.id}",
            )
        await self._notify_company(
            updated.company_id,
            NotificationType.ARRIVAL_REPORTED,
            "Un turno se cerró sin confirmar la llegada",
            (
                f"Nadie confirmó si la persona que avisó llegó a {turno}, y el turno "
                "se cerró. No suma a tu plan ni a tus cancelaciones. Si hubo un "
                "error, escribinos desde Soporte."
            ),
            link=f"/shifts?turno={updated.id}",
        )
        return updated
