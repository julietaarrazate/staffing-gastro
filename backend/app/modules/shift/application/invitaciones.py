"""Casos de uso de «Invitar a mi turno» (ADR-0046).

Viven en un mixin de `ShiftService` y no en un servicio aparte porque aceptar
una invitación es asignar y confirmar el turno en un paso, con las mismas
guardas y los mismos efectos que el resto del ciclo del turno
(`_accept_application`, `_reject_pending_applicants`,
`_withdraw_overlapping_applications`, avisos). `services.py` ya es largo: lo
nuevo queda acá.
"""

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from uuid import UUID

from app.core.dinero import pesos
from app.core.dt import naive
from app.core.tz import ARG_TZ, format_inicio_art, format_turno_art, hoy_art, to_art
from app.modules.identity.domain.cuentas_de_prueba import se_cruzan
from app.modules.notification.domain.value_objects import NotificationType
from app.modules.shift.application.scheduler_signal import notify_scheduler
from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.exceptions import (
    AssigneeBusyError,
    AssigneeNotFoundError,
    AssigneeNotVerifiedError,
    AssigneeUnavailableError,
    OverlappingShiftError,
    ShiftConcurrentModificationError,
)
from app.modules.shift.domain.invitacion import (
    MAX_INVITACIONES_RECIBIDAS_POR_DIA,
    MAX_INVITACIONES_VIGENTES_POR_TURNO,
    EstadoInvitacion,
    EstadoVisible,
    InvitacionATurno,
    InvitacionDuplicadaError,
    InvitacionNoEncontradaError,
    InvitacionVencidaError,
    InvitacionYaRespondidaError,
    PersonaNoInvitableError,
    TopeDeInvitacionesError,
    TurnoEmpezadoNoInvitableError,
    TurnoNoInvitableError,
    esta_vigente_para_el_turno,
    sigue_buscando,
    ronda_sin_respuesta,
    vencimiento_para,
)
from app.modules.shift.domain.lo_acordado import LoQueVio
from app.modules.shift.domain.repositories import InvitacionRepository
from app.modules.shift.domain.value_objects import COMMITTED_STATUSES, ShiftStatus

logger = logging.getLogger(__name__)

# Cuánto para atrás muestra «Invitaciones» a quien trabaja.
VENTANA_DE_INVITACIONES = timedelta(days=14)


def _ahora() -> datetime:
    return datetime.now(timezone.utc)


@dataclass
class ResumenDeInvitaciones:
    """Lo que el panel del comercio cuenta de un turno."""

    esperando: int = 0
    dijeron_que_no: int = 0
    vencidas: int = 0
    # Quien tiene el turno ahora llegó por una invitación aceptada.
    cubierto_por_invitacion: bool = False


class InvitacionesMixin:
    """Se mezcla en `ShiftService`: usa sus repositorios y sus pasos."""

    _invitaciones: InvitacionRepository | None

    def _repo_invitaciones(self) -> InvitacionRepository:
        if self._invitaciones is None:  # pragma: no cover - configuración
            raise RuntimeError("ShiftService sin repositorio de invitaciones")
        return self._invitaciones

    async def _persona_que_puede_tomar(
        self, worker_profile_id: UUID, company_id: UUID | None = None
    ):
        """Las mismas guardas que asignar: el perfil existe (y, con
        `company_id`, está en el mismo arenero que el comercio, ADR-0049), la
        cuenta está activa y, con la verificación obligatoria, la identidad
        verificada."""
        profile = await self._workers.get_by_id(worker_profile_id)
        if profile is None:
            raise AssigneeNotFoundError()
        user = await self._users.get_by_id(profile.user_id)
        if (
            company_id is not None
            and user is not None
            and not se_cruzan(
                user.is_test_account, await self.company_is_test_account(company_id)
            )
        ):
            # Para un comercio real una persona de prueba no existe (y al
            # revés): el mismo 404 que un perfil que no está.
            raise AssigneeNotFoundError()
        if user is None or not user.is_active:
            raise AssigneeUnavailableError()
        if self._verificacion_obligatoria and self._identity_verified is not None:
            if user.id not in await self._identity_verified([user.id]):
                raise AssigneeNotVerifiedError()
        return profile

    # --- Comercio -----------------------------------------------------------

    async def invitar(
        self, company_id: UUID, shift_id: UUID, worker_profile_id: UUID
    ) -> InvitacionATurno:
        """El comercio invita a UNA persona a un turno suyo que sigue
        buscando. Topes: una invitación por persona y turno, y como mucho
        `MAX_INVITACIONES_VIGENTES_POR_TURNO` esperando respuesta a la vez."""
        repo = self._repo_invitaciones()
        ahora = _ahora()
        shift = await self._get_owned(company_id, shift_id)
        if not esta_vigente_para_el_turno(shift, ahora):
            if sigue_buscando(shift, ahora):
                raise TurnoEmpezadoNoInvitableError(str(shift_id))
            raise TurnoNoInvitableError(str(shift_id))
        profile = await self._persona_que_puede_tomar(worker_profile_id, company_id)
        # Locks hasta el commit de `repo.add`, en el mismo orden que aceptar
        # (agenda de la persona, después el turno): los topes de 10 por turno
        # y 5 por día quedan exactos aunque dos invitaciones lleguen juntas.
        await self._workers.lock_agenda(worker_profile_id)
        await repo.bloquear_turno(shift_id)
        if await repo.get_by_shift_and_worker(shift_id, worker_profile_id) is not None:
            raise InvitacionDuplicadaError(str(shift_id))
        # «Recibo turnos» apagado, o ya recibió las del día (día argentino).
        if not profile.is_available:
            raise PersonaNoInvitableError(str(worker_profile_id))
        inicio_del_dia = datetime.combine(hoy_art(), datetime.min.time(), tzinfo=ARG_TZ)
        recibidas = await repo.count_received_since(
            worker_profile_id, inicio_del_dia.astimezone(timezone.utc)
        )
        if recibidas >= MAX_INVITACIONES_RECIBIDAS_POR_DIA:
            raise PersonaNoInvitableError(str(worker_profile_id))
        comprometidos = await self._shifts.list_by_worker_and_statuses(
            worker_profile_id, COMMITTED_STATUSES
        )
        if any(shift.overlaps(other) for other in comprometidos if other.id != shift.id):
            raise AssigneeBusyError()
        if await self._holds_equal_place(shift, worker_profile_id):
            raise AssigneeBusyError()
        invitaciones = await repo.list_by_shift(shift_id)
        if sum(i.ocupa_lugar(ahora) for i in invitaciones) >= MAX_INVITACIONES_VIGENTES_POR_TURNO:
            raise TopeDeInvitacionesError(str(shift_id))
        invitacion = await repo.add(
            InvitacionATurno(
                shift_id=shift_id,
                worker_profile_id=worker_profile_id,
                company_id=company_id,
                expires_at=vencimiento_para(shift.start_at, ahora),
            )
        )
        logger.info(
            "shift.invitation_sent",
            extra={"shift_id": str(shift_id), "worker_profile_id": str(worker_profile_id)},
        )
        await self._avisar_invitacion(shift, invitacion, ahora)
        # El vencimiento es una deadline nueva para el aviso «nadie contestó».
        notify_scheduler()
        return invitacion

    async def _avisar_invitacion(
        self, shift: Shift, invitacion: InvitacionATurno, ahora: datetime
    ) -> None:
        company = await self._companies.get_by_id(shift.company_id)
        local = (company.name if company is not None else None) or "Un local"
        puesto = shift.title or shift.position.label
        cuando = format_inicio_art(shift.start_at, ahora)
        await self._notify_worker(
            invitacion.worker_profile_id,
            NotificationType.SHIFT_INVITATION,
            f"{local} te invita: {puesto} {cuando}, {pesos(shift.pay_amount)}",
            f"¿Vas? La invitación vale hasta las {_hora_art(invitacion.expires_at)}.",
            link=f"/my-shifts?tab=invitaciones#invitacion-{invitacion.id}",
        )

    async def _invitaciones_sin_contestar(self, shift: Shift) -> list[InvitacionATurno]:
        """Las que siguen esperando un «Voy»: esa gente ya leyó este turno."""
        if self._invitaciones is None:
            return []
        ahora = _ahora()
        return [i for i in await self._invitaciones.list_by_shift(shift.id) if i.ocupa_lugar(ahora)]

    async def _avisar_cambio_a_invitados(self, shift: Shift) -> set[UUID]:
        """El comercio cambió el horario con invitaciones sin contestar: se le
        avisa a cada persona, con el plazo contado de nuevo desde ahora. Se
        invita una sola vez por persona y turno: con el plazo viejo, un cambio
        sobre la hora la dejaba afuera sin haber podido pensarlo. Devuelve a
        quiénes se les avisó."""
        if self._invitaciones is None:
            return set()
        ahora = _ahora()
        renovadas = await self._invitaciones.renovar_sin_contestar(
            shift.id, hasta=vencimiento_para(shift.start_at, ahora), ahora=ahora
        )
        if not renovadas:
            return set()
        nombre = await self._shift_name_with_company(shift)
        cuando = format_turno_art(shift.start_at, shift.end_at)
        for invitacion in renovadas:
            await self._notify_worker(
                invitacion.worker_profile_id,
                NotificationType.SHIFT_INVITATION,
                "Cambió el turno al que te invitaron",
                (
                    f"{nombre} ahora es el {cuando} y paga {pesos(shift.pay_amount)}. "
                    f"¿Vas? La invitación vale hasta las {_hora_art(invitacion.expires_at)}."
                ),
                link=f"/my-shifts?tab=invitaciones#invitacion-{invitacion.id}",
            )
        return {i.worker_profile_id for i in renovadas}

    async def invitaciones_del_turno(
        self, company_id: UUID, shift_id: UUID
    ) -> list[tuple[InvitacionATurno, EstadoVisible]]:
        shift = await self._get_owned(company_id, shift_id)
        ahora = _ahora()
        invitaciones = await self._repo_invitaciones().list_by_shift(shift_id)
        return [(i, i.estado_visible(shift, ahora)) for i in invitaciones]

    async def resumen_de_invitaciones(
        self, shifts: list[Shift]
    ) -> dict[UUID, ResumenDeInvitaciones]:
        """Para el panel: cuántas esperan, cuántas dijeron que no y cuántas
        vencieron, por turno, en una sola consulta."""
        if self._invitaciones is None or not shifts:
            return {}
        ahora = _ahora()
        por_turno = await self._invitaciones.list_by_shift_ids([s.id for s in shifts])
        resumen: dict[UUID, ResumenDeInvitaciones] = {}
        for shift in shifts:
            invitaciones = por_turno.get(shift.id)
            if not invitaciones:
                continue
            r = ResumenDeInvitaciones()
            for invitacion in invitaciones:
                estado = invitacion.estado_visible(shift, ahora)
                if estado == EstadoVisible.VIGENTE:
                    r.esperando += 1
                elif estado == EstadoVisible.RECHAZADA:
                    r.dijeron_que_no += 1
                elif estado == EstadoVisible.VENCIDA:
                    r.vencidas += 1
                elif (
                    estado == EstadoVisible.ACEPTADA
                    and shift.worker_profile_id == invitacion.worker_profile_id
                ):
                    r.cubierto_por_invitacion = True
            resumen[shift.id] = r
        return resumen

    async def turnos_con_ronda_abierta(self) -> list[UUID]:
        """Turnos con invitaciones cuya ronda sigue abierta: los que mira la
        pasada del scheduler (`run_invitation_round_check`)."""
        if self._invitaciones is None:
            return []
        return list(await self._invitaciones.shift_ids_con_ronda_abierta())

    async def cerrar_ronda_si_termino(
        self, shift_id: UUID, ahora: datetime | None = None
    ) -> datetime | None:
        """Si la ronda de invitaciones del turno terminó sin que nadie acepte
        (todas vencidas o rechazadas), UN aviso al comercio. Si sigue, devuelve
        el próximo vencimiento por delante (sin zona, en UTC, como todas las
        fechas que compara el scheduler)."""
        ahora = ahora or _ahora()
        repo = self._repo_invitaciones()
        invitaciones = await repo.list_by_shift(shift_id)
        shift = await self._shifts.get_by_id(shift_id)
        if shift is None:
            return None
        if not esta_vigente_para_el_turno(shift, ahora):
            # Se cubrió, se canceló o empezó: no hay nada que ofrecerle.
            await repo.cerrar_ronda(shift_id, ahora)
            return None
        if ronda_sin_respuesta(invitaciones, ahora):
            if not await repo.cerrar_ronda(shift_id, ahora):
                # Otro (el scheduler o un «No puedo» simultáneo) ya la cerró y avisó.
                return None
            await self._notify_company(
                shift.company_id,
                NotificationType.SHIFT_INVITATIONS_UNANSWERED,
                "Nadie aceptó tu invitación",
                (
                    f"Para {shift.title or shift.position.label} "
                    f"{format_inicio_art(shift.start_at, ahora)} ninguna de las personas "
                    "que invitaste dijo que va. Podés invitar a otras."
                ),
                link=f"/shifts?turno={shift.id}",
            )
            return None
        vigentes = [
            i.expires_at
            for i in invitaciones
            if i.ronda_cerrada_at is None and i.ocupa_lugar(ahora)
        ]
        return naive(min(vigentes)) if vigentes else None

    # --- Quien trabaja --------------------------------------------------------

    async def mis_invitaciones(
        self, worker_profile_id: UUID
    ) -> list[tuple[InvitacionATurno, Shift, EstadoVisible]]:
        ahora = _ahora()
        invitaciones = await self._repo_invitaciones().list_by_worker(
            worker_profile_id, since=ahora - VENTANA_DE_INVITACIONES
        )
        shifts = {s.id: s for s in await self._shifts.list_by_ids([i.shift_id for i in invitaciones])}
        resultado = []
        comercio_activo: dict[UUID, bool] = {}
        for invitacion in invitaciones:
            shift = shifts.get(invitacion.shift_id)
            if shift is None:
                continue
            estado = invitacion.estado_visible(shift, ahora)
            if estado == EstadoVisible.VIGENTE:
                # Comercio suspendido (ADR-0024): como sus turnos abiertos, la
                # invitación que todavía se puede aceptar deja de verse
                # mientras la cuenta no esté activa, y vuelve si se reactiva.
                if shift.company_id not in comercio_activo:
                    comercio_activo[shift.company_id] = await self.company_account_active(
                        shift.company_id
                    )
                if not comercio_activo[shift.company_id]:
                    continue
            resultado.append((invitacion, shift, estado))
        return resultado

    async def _mi_invitacion(
        self, worker_profile_id: UUID, invitacion_id: UUID
    ) -> InvitacionATurno:
        invitacion = await self._repo_invitaciones().get_by_id(invitacion_id)
        if invitacion is None or invitacion.worker_profile_id != worker_profile_id:
            raise InvitacionNoEncontradaError(str(invitacion_id))
        return invitacion

    async def aceptar_invitacion(
        self, worker_profile_id: UUID, invitacion_id: UUID, visto: LoQueVio | None = None
    ) -> Shift:
        """«Voy»: el turno queda asignado y confirmado en un solo paso, con
        las guardas de `confirm_assignment` (agenda serializada y regla de
        doble turno). No toca el uso del plan: se suma al cerrarse el turno
        (ADR-0048).

        `visto` es el horario y el pago que la persona tenía en pantalla: acá
        no hay un segundo paso donde darse cuenta, así que si el comercio los
        cambió en el medio es `TurnoCambioError` y decide de nuevo.

        Si otra persona ganó la carrera, o el turno dejó de buscar,
        `TurnoNoInvitableError` («Este turno ya se cubrió»). Si quien toca
        ya tiene el turno confirmado (doble toque), devuelve el turno sin
        hacer nada."""
        repo = self._repo_invitaciones()
        invitacion = await self._mi_invitacion(worker_profile_id, invitacion_id)
        shift = await self.get_shift(invitacion.shift_id)
        ahora = _ahora()
        if self._ya_es_mio(shift, worker_profile_id):
            return shift
        if invitacion.status != EstadoInvitacion.PENDIENTE:
            raise InvitacionYaRespondidaError(str(invitacion_id))
        if shift.status == ShiftStatus.CANCELADO:
            raise TurnoNoInvitableError(str(shift.id))
        if invitacion.vencida(ahora):
            raise InvitacionVencidaError(str(invitacion_id))
        if not esta_vigente_para_el_turno(shift, ahora):
            raise TurnoNoInvitableError(str(shift.id))
        if not se_cruzan(
            await self._worker_is_test_account(worker_profile_id),
            await self.company_is_test_account(shift.company_id),
        ):
            # Arenero (ADR-0049): si una de las dos cuentas cambió de marca
            # después de invitar, para esta persona la invitación no existe.
            raise InvitacionNoEncontradaError(str(invitacion_id))
        if not await self.company_account_active(shift.company_id):
            # Comercio suspendido (ADR-0024): su turno está oculto y nadie lo
            # toma. El mismo 404 que da el detalle de ese turno.
            raise InvitacionNoEncontradaError(str(invitacion_id))
        shift.ensure_es_lo_que_vio(visto)
        await self._persona_que_puede_tomar(worker_profile_id)

        await self._workers.lock_agenda(worker_profile_id)
        others = await self._shifts.list_by_worker_and_statuses(
            worker_profile_id, COMMITTED_STATUSES
        )
        others = [s for s in others if s.id != shift.id]
        if any(shift.overlaps(other) for other in others):
            raise OverlappingShiftError(
                "Ya tenés un turno confirmado que se superpone con este horario."
            )
        if await self._holds_equal_place(shift, worker_profile_id):
            raise OverlappingShiftError("Ya te eligieron para otro lugar de este evento.")
        shift.assign(worker_profile_id)
        shift.confirm(others)
        try:
            updated = await self._shifts.update(shift)
        except ShiftConcurrentModificationError:
            # Alguien escribió el turno entre la lectura y el guardado. Si
            # fue esta misma persona (doble toque desde dos pantallas), listo;
            # si el turno ya no busca a nadie, se cubrió; si sigue buscando,
            # fue otro cambio (una edición): que vuelva a intentar.
            fresco = await self.get_shift(invitacion.shift_id)
            if self._ya_es_mio(fresco, worker_profile_id):
                return fresco
            if not esta_vigente_para_el_turno(fresco, _ahora()):
                raise TurnoNoInvitableError(str(fresco.id)) from None
            raise
        logger.info(
            "shift.invitation_accepted",
            extra={"shift_id": str(updated.id), "worker_profile_id": str(worker_profile_id)},
        )
        invitacion.aceptar(ahora)
        await repo.update(invitacion)
        await repo.cerrar_ronda(updated.id, ahora)
        await self._accept_application(updated.id, worker_profile_id)
        await self._reject_pending_applicants(updated.id)
        nombre = await self._worker_name(worker_profile_id) or "La persona que invitaste"
        await self._notify_company(
            updated.company_id,
            NotificationType.SHIFT_CONFIRMED,
            f"¡Oído! {nombre} aceptó tu invitación",
            (
                f"Va {format_inicio_art(updated.start_at, ahora)} a cubrir "
                f"{updated.title or updated.position.label}. Ya quedó confirmado."
            ),
            link=f"/shifts?turno={updated.id}",
        )
        await self._withdraw_overlapping_applications(worker_profile_id, updated)
        notify_scheduler()
        return updated

    @staticmethod
    def _ya_es_mio(shift: Shift, worker_profile_id: UUID) -> bool:
        return shift.worker_profile_id == worker_profile_id and shift.status in COMMITTED_STATUSES

    async def rechazar_invitacion(
        self, worker_profile_id: UUID, invitacion_id: UUID
    ) -> InvitacionATurno:
        """«No puedo». Repetirlo no hace nada; una vencida queda vencida. Si
        con esto la ronda terminó sin nadie, se le avisa al comercio."""
        repo = self._repo_invitaciones()
        invitacion = await self._mi_invitacion(worker_profile_id, invitacion_id)
        ahora = _ahora()
        if invitacion.status == EstadoInvitacion.RECHAZADA or invitacion.vencida(ahora):
            return invitacion
        invitacion.rechazar(ahora)
        saved = await repo.update(invitacion)
        try:
            await self.cerrar_ronda_si_termino(invitacion.shift_id, ahora)
        except Exception:
            # Ya quedó rechazada: que falle el aviso no puede deshacerlo.
            logger.exception("Aviso de ronda sin respuesta: fallo inesperado")
        return saved


def _hora_art(moment: datetime) -> str:
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return f"{to_art(moment):%H:%M}"
