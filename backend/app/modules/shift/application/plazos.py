"""Casos de uso de los plazos del turno: confirmar a tiempo y marcar la salida
(ADR-0053).

Viven en un mixin de `ShiftService` por lo mismo que `invitaciones.py`: usan
los mismos pasos que el resto del ciclo del turno (`_record_reopen`,
`_announce_reopen`, avisos) y `services.py` ya es largo.

Las reglas son del dominio: cuánto dura cada plazo y qué toca en cada momento,
en `plazo_de_respuesta.py` y `salida.py`; qué transición vale, en `Shift`.
"""

import logging
from datetime import datetime, timezone
from uuid import UUID

from app.core.tz import format_dia_y_hora_art, format_duracion, format_hasta_art
from app.modules.application.domain.value_objects import MotivoDesasignacion
from app.modules.notification.domain.value_objects import NotificationType
from app.modules.shift.application.scheduler_signal import notify_scheduler
from app.modules.shift.domain.entities import Reapertura, Shift
from app.modules.shift.domain.problema import (
    SIGUE_EN_PAUSA_A_LA_PERSONA,
    SIGUE_EN_PAUSA_AL_COMERCIO,
)
from app.modules.shift.domain.salida import SALIDA_SOLA

logger = logging.getLogger(__name__)


def _ahora() -> datetime:
    return datetime.now(timezone.utc)


class PlazosMixin:
    """Se mezcla en `ShiftService`: usa sus repositorios y sus pasos."""

    # --- La persona elegida que todavía no confirmó --------------------------

    async def list_shifts_awaiting_confirmation(self) -> list[Shift]:
        """Turnos con alguien elegido y su plazo para confirmar corriendo o
        cumplido. Sin scoping por comercio: los recorre el scheduler."""
        return await self._shifts.list_awaiting_confirmation()

    async def send_confirm_reminder(self, shift_id: UUID) -> Shift:
        """A mitad del plazo se le recuerda a la persona elegida que falta que
        confirme, con la hora límite. Una vez por plazo: la marca se toma antes
        de avisar y no sube la versión (ADR-0016)."""
        shift = await self.get_shift(shift_id)
        claimed = shift.worker_profile_id is not None and (
            await self._shifts.mark_confirm_reminder_sent(
                shift.id, shift.worker_profile_id, _ahora()
            )
        )
        updated = await self.get_shift(shift_id)
        # Entre la marca y esta lectura pudo confirmar o rechazar.
        if not claimed or updated.worker_profile_id is None or updated.confirm_by is None:
            return updated
        company = await self._companies.get_by_id(updated.company_id)
        local = (company.name if company is not None else None) or "Un local"
        await self._notify_worker(
            updated.worker_profile_id,
            NotificationType.CONFIRM_REMINDER,
            f"¿Vas? Tenés hasta {format_hasta_art(updated.confirm_by)}",
            f"{local} te eligió para {format_dia_y_hora_art(updated.start_at)} y falta que "
            "confirmes. Si no contestás a tiempo, el turno vuelve a buscar personal.",
            link=f"/my-shifts?turno={updated.id}",
        )
        return updated

    async def expire_assignment(self, shift_id: UUID) -> Shift:
        """La persona elegida no confirmó a tiempo: el turno vuelve a buscar
        personal (lo dispara el scheduler).

        No es una falta de nadie: no se registra ninguna cancelación. La
        postulación queda con su marca («No contestó a tiempo»), al final de la
        lista del comercio, y ella se puede volver a postular. Los demás
        postulantes vuelven a estar en carrera y el comercio se entera en el
        momento, con el link para elegir a otra persona."""
        shift = await self.get_shift(shift_id)
        worker_profile_id = shift.worker_profile_id
        suspendida = not await self.company_account_active(shift.company_id)
        outcome = shift.expire_assignment(company_suspended=suspendida)
        updated = await self._shifts.update(shift)
        logger.info(
            "shift.assignment_expired",
            extra={
                "shift_id": str(updated.id),
                "company_id": str(updated.company_id),
                "worker_profile_id": str(worker_profile_id),
                "outcome": outcome.value,
            },
        )
        await self._record_reopen(
            updated,
            outcome,
            left_worker_profile_id=worker_profile_id,
            motivo=MotivoDesasignacion.SIN_RESPUESTA,
        )
        await self._avisar_que_dejo_de_ser_suyo(
            updated, worker_profile_id, outcome, MotivoDesasignacion.SIN_RESPUESTA
        )
        await self._announce_reopen(
            updated,
            outcome,
            left_worker_profile_id=worker_profile_id,
            motivo=MotivoDesasignacion.SIN_RESPUESTA,
        )
        return updated

    async def unassign_worker(self, company_id: UUID, shift_id: UUID) -> Shift:
        """«Elegir a otra persona»: el comercio no espera más a quien eligió y
        todavía no confirmó.

        No le cuesta reputación a nadie. A la persona se le avisa; al comercio
        no (lo acaba de hacer), pero si el turno ya había empezado se reofrece
        como cualquier otro que se reabre tarde (U080)."""
        shift = await self._get_owned(company_id, shift_id)
        worker_profile_id = shift.worker_profile_id
        outcome = shift.unassign()
        updated = await self._shifts.update(shift)
        logger.info(
            "shift.unassigned",
            extra={
                "shift_id": str(updated.id),
                "company_id": str(company_id),
                "worker_profile_id": str(worker_profile_id),
                "outcome": outcome.value,
            },
        )
        await self._record_reopen(
            updated,
            outcome,
            left_worker_profile_id=worker_profile_id,
            motivo=MotivoDesasignacion.CAMBIO,
        )
        await self._avisar_que_dejo_de_ser_suyo(
            updated, worker_profile_id, outcome, MotivoDesasignacion.CAMBIO
        )
        if outcome is Reapertura.REOFRECIDO:
            await self._notify_reoffer(updated)
        # El turno volvió a buscar: la cobertura y las tandas de avisos tienen
        # plazos nuevos.
        notify_scheduler()
        return updated

    async def _avisar_que_dejo_de_ser_suyo(
        self,
        shift: Shift,
        worker_profile_id: UUID | None,
        outcome: Reapertura,
        motivo: MotivoDesasignacion,
    ) -> None:
        """A quien fue elegido y no llegó a confirmar: que ya no tiene el turno,
        por qué, y que no le pesa. Sin esto lo descubría al querer confirmar.

        Nunca propaga: el turno ya se reabrió, y que falle este aviso no puede
        dejar al comercio sin el suyo."""
        if worker_profile_id is None:
            return
        try:
            nombre = await self._shift_name_with_company(shift)
            if motivo is MotivoDesasignacion.CAMBIO:
                titulo = "El comercio va a elegir a otra persona"
                mensaje = (
                    f"{nombre}: todavía no habías confirmado y el comercio no pudo "
                    "esperar más. No afecta tu reputación."
                )
                link = "/feed"
            elif outcome is Reapertura.SIN_CUBRIR or not await self.company_account_active(
                shift.company_id
            ):
                titulo = "Se pasó el tiempo para confirmar"
                mensaje = (
                    f"{nombre}: no llegaste a confirmar y el turno ya no está "
                    "disponible. No afecta tu reputación."
                )
                link = "/feed"
            else:
                titulo = "Se pasó el tiempo para confirmar"
                mensaje = (
                    f"{nombre}: no llegaste a confirmar y el turno volvió a buscar "
                    "personal. No afecta tu reputación. Si todavía te sirve, "
                    "postulate de nuevo."
                )
                link = f"/turno/{shift.id}"
            await self._notify_worker(
                worker_profile_id,
                NotificationType.ASSIGNMENT_ENDED,
                titulo,
                mensaje,
                link=link,
            )
        except Exception:
            logger.exception(
                "Aviso de que el turno ya no es suyo: fallo inesperado, no se "
                "propaga (shift_id=%s)",
                shift.id,
            )

    # --- La salida que nadie marcó -------------------------------------------

    async def list_shifts_awaiting_check_out(self) -> list[Shift]:
        """Turnos con la llegada marcada y sin la salida, para el scheduler."""
        return await self._shifts.list_awaiting_check_out()

    async def company_check_out(self, company_id: UUID, shift_id: UUID) -> Shift:
        """«Ya se fue»: el comercio marca la salida de quien no la marcó, para
        poder cerrar y pagar el turno. La persona se entera."""
        shift = await self._get_owned(company_id, shift_id)
        worker_profile_id = shift.worker_profile_id
        shift.company_check_out()
        updated = await self._shifts.update(shift)
        logger.info(
            "shift.checked_out_by_company",
            extra={"shift_id": str(updated.id), "company_id": str(company_id)},
        )
        if worker_profile_id is not None:
            await self._notify_worker(
                worker_profile_id,
                NotificationType.CHECK_OUT_MARKED,
                "El comercio marcó tu salida",
                (
                    f"{await self._shift_name_with_company(updated)}: no la habías "
                    "marcado. No afecta tu reputación. "
                    + (
                        SIGUE_EN_PAUSA_A_LA_PERSONA
                        if updated.problem_open
                        else "Te avisamos cuando cierre el turno."
                    )
                ),
                link=f"/my-shifts?turno={updated.id}",
            )
        return updated

    async def send_check_out_reminder(self, shift_id: UUID) -> Shift:
        """Terminó el horario y nadie marcó la salida: un aviso a cada uno, una
        sola vez. A la persona, que la marque desde donde esté; al comercio,
        que si ya se fue la puede marcar él. Mismo patrón que
        `send_finish_reminder`: con la cuenta del comercio suspendida, a él no
        se le avisa nada (ADR-0024)."""
        shift = await self.get_shift(shift_id)
        claimed = shift.worker_profile_id is not None and (
            await self._shifts.mark_check_out_reminder_sent(
                shift.id, shift.worker_profile_id, _ahora()
            )
        )
        updated = await self.get_shift(shift_id)
        # Entre la marca y esta lectura alguien pudo marcar la salida.
        if not claimed or updated.worker_profile_id is None or not updated.awaits_check_out():
            return updated
        turno = f"\"{updated.title or updated.position.label}\""
        # En pausa por un aviso de problema (ADR-0057) la salida se sigue
        # pidiendo, pero sin prometer un cierre que el comercio no puede hacer.
        en_pausa = updated.problem_open
        await self._notify_worker(
            updated.worker_profile_id,
            NotificationType.CHECK_OUT_REMINDER,
            "¿Ya terminaste?",
            (
                f"Cuando termines, marcá tu salida de {turno}"
                + (
                    ". "
                    if en_pausa
                    else ": así el comercio puede cerrar el turno y registrar el pago. "
                )
                + "Podés hacerlo desde donde estés."
            ),
            link=f"/my-shifts?turno={updated.id}",
        )
        if await self.company_account_active(updated.company_id):
            nombre = await self._worker_name(updated.worker_profile_id) or "La persona asignada"
            await self._notify_company(
                updated.company_id,
                NotificationType.WORKER_NOT_CHECKED_OUT,
                f"{nombre} todavía no marcó la salida",
                (
                    f"Terminó el horario de {turno}. Si ya se fue, tocá «Ya se fue»"
                    + ("" if en_pausa else " para poder cerrar el turno")
                    + ". Si sigue trabajando, no hace falta que hagas nada."
                ),
                link=f"/shifts?turno={updated.id}",
            )
        return updated

    async def auto_check_out(self, shift_id: UUID) -> Shift:
        """Oído marca la salida que nadie marcó, a las `SALIDA_SOLA` del fin del
        turno (lo dispara el scheduler). Desde ahí corre el cierre de siempre:
        recordatorio a las 24 horas y cierre solo a las 72.

        La hora queda como lo que es, cuándo la marcó Oído (`check_out_by`): no
        se inventa a qué hora se fue la persona."""
        shift = await self.get_shift(shift_id)
        shift.auto_check_out()
        updated = await self._shifts.update(shift)
        logger.info(
            "shift.auto_checked_out",
            extra={"shift_id": str(updated.id), "company_id": str(updated.company_id)},
        )
        pasaron = f"Pasaron {format_duracion(SALIDA_SOLA)} del fin"
        if updated.worker_profile_id is not None:
            await self._notify_worker(
                updated.worker_profile_id,
                NotificationType.CHECK_OUT_MARKED,
                "Marcamos tu salida",
                (
                    f"{pasaron} de {await self._shift_name_with_company(updated)} y "
                    "nadie la había marcado. No afecta tu reputación. "
                    + (
                        SIGUE_EN_PAUSA_A_LA_PERSONA
                        if updated.problem_open
                        else "Te avisamos cuando el comercio cierre el turno."
                    )
                ),
                link=f"/my-shifts?turno={updated.id}",
            )
        if await self.company_account_active(updated.company_id):
            nombre = await self._worker_name(updated.worker_profile_id) or "la persona asignada"
            await self._notify_company(
                updated.company_id,
                # El mismo tipo que «te falta cerrar un turno», que es lo que le
                # toca hacer. Su push no despierta: puede caer de madrugada.
                NotificationType.SHIFT_FINISH_REMINDER,
                f"Marcamos la salida de {nombre}",
                (
                    f"{pasaron} de \"{updated.title or updated.position.label}\" y nadie la "
                    "había marcado. "
                    + (
                        SIGUE_EN_PAUSA_AL_COMERCIO
                        if updated.problem_open
                        else "Te falta cerrar el turno, para calificar y registrar el pago."
                    )
                ),
                link=f"/shifts?turno={updated.id}",
            )
        return updated
