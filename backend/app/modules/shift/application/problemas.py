"""Casos de uso de «Hubo un problema» (ADR-0057).

Viven en un mixin de `ShiftService` porque resolver un aviso cierra el turno
con los mismos efectos que el resto del ciclo (`_save_finished`,
`_reject_pending_applicants`, los contadores de reputación y los avisos).
`services.py` ya es largo: lo nuevo queda acá. Las reglas, en
`domain/problema.py` y en la entidad.

El molde es «Todavía no cobré» (`report_payment_missing`): primero queda
guardada la marca; después se abre la consulta de Soporte por el puerto y se
avisa. Si algo de eso falla, el reintento lo termina sin repetir la marca.
"""

import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from uuid import UUID

from app.core.tz import format_inicio_art, to_art
from app.modules.notification.domain.admin_alerts import AdminAlert, AdminAlertKind
from app.modules.notification.domain.value_objects import NotificationType
from app.modules.shift.application.scheduler_signal import notify_scheduler
from app.modules.shift.domain.cobro import PLAZO_DE_PAGO_A_TIEMPO
from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.exceptions import (
    ProblemReportNotAllowedError,
    ShiftConcurrentModificationError,
)
from app.modules.shift.domain.value_objects import PROBLEM_REPORT_STATUSES
from app.modules.shift.domain.problema import (
    ETIQUETA_DEL_MOTIVO,
    MAX_DETALLE,
    MotivoDeProblema,
    QuienAviso,
    ResultadoDeProblema,
    responde_hasta,
)

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class ProblemaEnTurno:
    """Un aviso abierto, como lo necesita la administración para resolverlo:
    el turno y quiénes son las dos partes."""

    shift: Shift
    company_name: str | None
    company_user_id: UUID | None
    worker_name: str | None
    worker_user_id: UUID | None


class ProblemasMixin:
    async def report_problem_as_worker(
        self,
        worker_profile_id: UUID,
        shift_id: UUID,
        *,
        reason: MotivoDeProblema,
        detail: str = "",
        now: datetime | None = None,
    ) -> Shift:
        """La persona asignada avisa que el turno salió mal."""
        shift = await self._get_assigned_to(worker_profile_id, shift_id)
        return await self._report_problem(shift, QuienAviso.PERSONA, reason, detail, now)

    async def report_problem_as_company(
        self,
        company_id: UUID,
        shift_id: UUID,
        *,
        reason: MotivoDeProblema,
        detail: str = "",
        now: datetime | None = None,
    ) -> Shift:
        """El comercio dueño avisa que el turno salió mal."""
        shift = await self._get_owned(company_id, shift_id)
        return await self._report_problem(shift, QuienAviso.COMERCIO, reason, detail, now)

    async def _report_problem(
        self,
        shift: Shift,
        by: QuienAviso,
        reason: MotivoDeProblema,
        detail: str | None,
        now: datetime | None,
    ) -> Shift:
        """`detail=None` es el reloj terminando un aviso que quedó a medias
        (`complete_problem_report`): lo que la persona haya escrito no llegó."""
        changed = shift.report_problem(by, reason, now)
        if changed:
            shift = await self._shifts.update(shift)
            logger.info(
                "shift.problem_reported",
                extra={"shift_id": str(shift.id), "by": by.value, "reason": reason.value},
            )
            # Plazos nuevos para el reloj: terminar el aviso si lo que sigue
            # falla, y cerrarlo solo si nadie lo resuelve.
            notify_scheduler()
        # Lo que sigue (consulta y avisos) puede fallar después de que la marca
        # quedó guardada: el reintento lo completa. Sin consulta guardada, el
        # aviso todavía no terminó.
        abrir = self._payment_reports is not None and shift.problem_ticket_id is None
        if not changed and not abrir:
            return shift

        perfil = (
            await self._workers.get_by_id(shift.worker_profile_id)
            if shift.worker_profile_id is not None
            else None
        )
        comercio = await self._companies.get_by_id(shift.company_id)
        persona = (
            await self._worker_name(shift.worker_profile_id) or "La persona asignada"
        )
        local = (comercio.name if comercio is not None else None) or "el comercio"
        quien_user_id = (
            (perfil.user_id if perfil is not None else None)
            if by is QuienAviso.PERSONA
            else (comercio.user_id if comercio is not None else None)
        )
        fecha = f"{to_art(shift.start_at):%d/%m}"
        titulo = shift.title or shift.position.label
        motivo = ETIQUETA_DEL_MOTIVO[shift.problem_reason or reason]
        avisa = persona if by is QuienAviso.PERSONA else local

        if abrir and quien_user_id is None:
            logger.error(
                "shift.problem_report_without_account",
                extra={"shift_id": str(shift.id), "by": by.value},
            )
            abrir = False
            # Un reintento que tampoco puede abrir la consulta no repite los
            # avisos que ya salieron la primera vez.
            if not changed:
                return shift
        if abrir:
            assert self._payment_reports is not None and quien_user_id is not None
            dicho = (detail or "").strip()[:MAX_DETALLE]
            if dicho:
                cuenta = f" Contó: «{dicho}»"
            elif detail is None:
                cuenta = (
                    " El aviso quedó a medias y lo que haya escrito no llegó a "
                    "guardarse: conviene preguntarle qué pasó."
                )
            else:
                cuenta = " No escribió más detalle."
            ticket_id = await self._payment_reports.open_problem_ticket(
                user_id=quien_user_id,
                shift_id=shift.id,
                subject=f"Hubo un problema en el turno del {fecha}",
                body=(
                    f"{avisa} avisó desde la app que hubo un problema en el turno "
                    f"\"{titulo}\" del {fecha} ({persona} en {local}). "
                    f"Motivo: {motivo}.{cuenta} El turno queda en pausa hasta que "
                    "Oído lo revise."
                ),
            )
            shift = await self._anotar_la_consulta(shift, ticket_id)
        if self._admin_alerts is not None:
            await self._admin_alerts.send(
                AdminAlert(
                    kind=AdminAlertKind.PROBLEMA_EN_TURNO,
                    title=f"Avisaron un problema en un turno del {fecha}",
                    message=(
                        f"{titulo} en {local}. Avisó "
                        f"{'quien lo trabajó' if by is QuienAviso.PERSONA else 'el comercio'}: "
                        f"{motivo}. El turno queda en pausa hasta que lo resuelvas."
                    ),
                    link="/admin/problemas",
                    about_user_id=quien_user_id,
                )
            )

        assert shift.problem_reported_at is not None
        hasta = format_inicio_art(
            responde_hasta(shift.problem_reported_at), datetime.now(timezone.utc)
        )
        pausa = (
            "El turno queda en pausa: no se cierra ni cambia la reputación de nadie "
            "hasta que Oído lo revise. Si querés contar tu versión, escribinos desde "
            f"Soporte: tenés tiempo hasta {hasta}."
        )
        if by is QuienAviso.PERSONA:
            if await self.company_account_active(shift.company_id):
                await self._notify_company(
                    shift.company_id,
                    NotificationType.WORKER_REPORTED_PROBLEM,
                    f"{persona} avisó un problema",
                    f"{persona} avisó que hubo un problema en el turno del {fecha}. {pausa}",
                    link=f"/shifts?turno={shift.id}",
                )
        elif shift.worker_profile_id is not None:
            await self._notify_worker(
                shift.worker_profile_id,
                NotificationType.PROBLEM_REPORTED,
                "El comercio avisó un problema",
                f"{local} avisó que hubo un problema en el turno del {fecha}. {pausa}",
                link=f"/my-shifts?turno={shift.id}",
            )
        return shift

    async def _anotar_la_consulta(self, shift: Shift, ticket_id: UUID) -> Shift:
        """Deja anotada en el turno la consulta recién abierta. Si en ese
        instante alguien tocó el turno (la otra parte marcó la salida), se
        anota sobre el turno como quedó: la consulta ya existe, y dejarla sin
        anotar haría que el reintento abriera otra por lo mismo."""
        shift.problem_ticket_id = ticket_id
        try:
            return await self._shifts.update(shift)
        except ShiftConcurrentModificationError:
            fresco = await self.get_shift(shift.id)
            if fresco.problem_ticket_id is not None:
                return fresco
            fresco.problem_ticket_id = ticket_id
            return await self._shifts.update(fresco)

    async def complete_problem_report(self, shift_id: UUID) -> Shift:
        """El reloj termina un aviso que quedó a medias: la marca se guardó (el
        turno ya está en pausa) y falló abrir la consulta, así que no hubo
        consulta, ni aviso a la administración, ni aviso a la otra parte, que
        tiene 48 horas para contar su versión y no sabía que corrían.

        Mientras el diálogo está abierto lo reintenta quien avisó; si lo cerró,
        el botón ya no está (el turno tiene un aviso) y sin esto no lo
        terminaba nadie. Si ya está completo, no hace nada; tampoco si el turno
        ya se cerró por otro camino (`Shift.resolve_problem`): avisar «queda
        en pausa» de un turno cerrado sería mentira."""
        shift = await self.get_shift(shift_id)
        if (
            not shift.problem_open
            or shift.status not in PROBLEM_REPORT_STATUSES
            or shift.problem_ticket_id is not None
            or shift.problem_reported_by is None
            or shift.problem_reason is None
        ):
            return shift
        return await self._report_problem(
            shift, shift.problem_reported_by, shift.problem_reason, None, None
        )

    # --- Administración y reloj ----------------------------------------------

    async def list_shifts_with_open_problem(self) -> list[Shift]:
        """Para el scheduler: los avisos abiertos, sin scoping por comercio."""
        return await self._shifts.list_with_open_problem()

    async def list_open_problems(self) -> list[ProblemaEnTurno]:
        """Los avisos abiertos con las dos partes, del más viejo al más nuevo,
        para la pantalla de la administración."""
        abiertos: list[ProblemaEnTurno] = []
        for shift in await self._shifts.list_with_open_problem():
            comercio = await self._companies.get_by_id(shift.company_id)
            perfil = (
                await self._workers.get_by_id(shift.worker_profile_id)
                if shift.worker_profile_id is not None
                else None
            )
            abiertos.append(
                ProblemaEnTurno(
                    shift=shift,
                    company_name=comercio.name if comercio is not None else None,
                    company_user_id=comercio.user_id if comercio is not None else None,
                    worker_name=await self._worker_name(shift.worker_profile_id),
                    worker_user_id=perfil.user_id if perfil is not None else None,
                )
            )
        return abiertos

    async def resolve_problem(
        self,
        admin_user_id: UUID | None,
        shift_id: UUID,
        resultado: ResultadoDeProblema,
        *,
        now: datetime | None = None,
    ) -> Shift:
        """La administración cierra el aviso con un resultado (o el reloj, con
        `admin_user_id=None`). Cada resultado tiene sus efectos:

        - `TRABAJADO`: los del cierre común (`_save_finished`): turno
          completado y puntualidad para la persona, uso del plan del comercio.
        - `PARCIAL`: ninguno. Nadie suma ni resta.
        - `PERSONA_SE_FUE`: una ausencia para la persona.
        - `COMERCIO_NO_DEJO`: una cancelación tardía para el comercio.

        Dos resoluciones a la vez: gana una sola, por la versión del turno
        (ADR-0016); la otra falla antes de cualquier efecto.

        Si el turno ya se había cerrado por otro camino (`Shift.resolve_problem`
        devuelve `False`), sólo se cierra la marca: sin efectos y sin avisos,
        porque para las dos partes no cambió nada."""
        shift = await self.get_shift(shift_id)
        worker_profile_id = shift.worker_profile_id
        if not shift.resolve_problem(resultado, admin_user_id, now):
            updated = await self._shifts.update(shift)
            logger.warning(
                "shift.problem_closed_without_effects",
                extra={"shift_id": str(updated.id), "status": updated.status.value},
            )
            return updated
        if resultado is ResultadoDeProblema.TRABAJADO:
            # El aviso de «ya podés calificar» va en el de la resolución.
            updated = await self._save_finished(shift, avisar=False)
        else:
            updated = await self._shifts.update(shift)
            await self._reject_pending_applicants(updated.id)
            if (
                resultado is ResultadoDeProblema.PERSONA_SE_FUE
                and worker_profile_id is not None
                and await self._counts_for_worker(updated, worker_profile_id)
            ):
                await self._workers.record_no_show(worker_profile_id)
            if resultado is ResultadoDeProblema.COMERCIO_NO_DEJO and (
                await self._counts_for_company(updated, worker_profile_id)
            ):
                await self._companies.record_late_cancellation(updated.company_id)
        logger.info(
            "shift.problem_resolved",
            extra={
                "shift_id": str(updated.id),
                "resultado": resultado.value,
                "automatic": admin_user_id is None,
            },
        )
        await self._notify_problem_resolved(
            updated, resultado, automatic=admin_user_id is None
        )
        return updated

    async def auto_resolve_problem(self, shift_id: UUID) -> Shift:
        """El reloj cierra el aviso que la administración no resolvió en
        `PLAZO_PARA_RESOLVER` (ADR-0053: nada queda esperando para siempre).
        Como `PARCIAL`: sin efectos para ninguna de las dos. Si en el medio lo
        resolvió una persona, no hace nada."""
        try:
            return await self.resolve_problem(None, shift_id, ResultadoDeProblema.PARCIAL)
        except (ProblemReportNotAllowedError, ShiftConcurrentModificationError):
            return await self.get_shift(shift_id)

    async def _notify_problem_resolved(
        self, shift: Shift, resultado: ResultadoDeProblema, *, automatic: bool
    ) -> None:
        nombre = shift.title or shift.position.label
        comercio = await self._companies.get_by_id(shift.company_id)
        local = (comercio.name if comercio is not None else None) or "el comercio"
        persona = await self._worker_name(shift.worker_profile_id) or "la persona"
        inicio = (
            "Pasaron 7 días sin que se resolviera el aviso y "
            if automatic
            else "Oído revisó el aviso y "
        )
        cobro = "Lo que trabajaste se paga igual: decinos en Mis turnos si ya cobraste."
        pago = "Si corresponde pagar lo trabajado, marcalo como pagado desde el turno."
        a_la_persona = {
            ResultadoDeProblema.TRABAJADO: (
                f"{inicio}\"{nombre}\" quedó cerrado como trabajado. Ya podés "
                f"calificar a {local}."
            ),
            ResultadoDeProblema.PARCIAL: (
                f"{inicio}\"{nombre}\" quedó cerrado sin cambios en tu reputación. {cobro}"
            ),
            ResultadoDeProblema.PERSONA_SE_FUE: (
                f"{inicio}\"{nombre}\" quedó cerrado como no trabajado: cuenta como "
                "una ausencia en tu perfil. Si creés que es un error, escribinos "
                "desde Soporte."
            ),
            ResultadoDeProblema.COMERCIO_NO_DEJO: (
                f"{inicio}\"{nombre}\" quedó cerrado: no cambia tu reputación y al "
                f"comercio le cuenta como una cancelación tardía. {cobro}"
            ),
        }
        a_tiempo_hasta = format_inicio_art(
            shift.payment_due_from + PLAZO_DE_PAGO_A_TIEMPO, datetime.now(timezone.utc)
        )
        al_comercio = {
            ResultadoDeProblema.TRABAJADO: (
                f"{inicio}\"{nombre}\" quedó cerrado como trabajado. Te queda "
                "marcarlo como pagado: para que cuente como pago a tiempo, "
                f"registralo hasta {a_tiempo_hasta}."
            ),
            ResultadoDeProblema.PARCIAL: (
                f"{inicio}\"{nombre}\" quedó cerrado sin cambios en la reputación de "
                f"nadie. {pago}"
            ),
            ResultadoDeProblema.PERSONA_SE_FUE: (
                f"{inicio}\"{nombre}\" quedó cerrado: a {persona} le cuenta como una "
                f"ausencia. {pago}"
            ),
            ResultadoDeProblema.COMERCIO_NO_DEJO: (
                f"{inicio}\"{nombre}\" quedó cerrado y te cuenta como una cancelación "
                "tardía. Lo que la persona trabajó se paga igual: marcalo como "
                "pagado desde el turno. Si creés que es un error, escribinos desde "
                "Soporte."
            ),
        }
        if shift.worker_profile_id is not None:
            await self._notify_worker(
                shift.worker_profile_id,
                NotificationType.PROBLEM_RESOLVED,
                "Se resolvió el aviso de tu turno",
                a_la_persona[resultado],
                link=f"/my-shifts?turno={shift.id}",
            )
        if await self.company_account_active(shift.company_id):
            await self._notify_company(
                shift.company_id,
                NotificationType.SHIFT_PROBLEM_RESOLVED,
                "Se resolvió el aviso de un turno",
                al_comercio[resultado],
                link=f"/shifts?turno={shift.id}",
            )

