"""Casos de uso de salir a buscar a alguien para un turno (ADR-0054): a quiénes
se les avisa al publicarlo y qué pasa mientras sigue sin nadie.

Viven en un mixin de `ShiftService` por lo mismo que `plazos.py`. Las reglas son
del dominio: cuándo toca cada tanda, en `tandas_de_avisos.py`; qué es urgente, en
`urgente.py`; quién está cerca y en qué orden, en el motor de matching.
"""

import logging
from collections import Counter
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from uuid import UUID

from app.core.dinero import pesos
from app.core.dt import naive
from app.core.tz import format_dia_y_hora_art, format_duracion, to_art
from app.modules.application.domain.value_objects import ApplicationStatus
from app.modules.matching.domain.entities import MatchResult, ShiftRequirement
from app.modules.matching.domain.repositories import NearArea
from app.modules.matching.domain.scoring import DEFAULT_MAX_RADIUS_KM, rank_candidates
from app.modules.matching.domain.value_objects import (
    DEFAULT_WEIGHTS,
    ESCALATION_RADIUS_KM,
    SIN_ABRIR_LA_APP,
    URGENTE_WEIGHTS,
)
from app.modules.notification.domain.admin_alerts import AdminAlert, AdminAlertKind
from app.modules.notification.domain.entities import Notification
from app.modules.notification.domain.value_objects import NotificationType
from app.modules.shift.application.scheduler_signal import notify_scheduler
from app.modules.shift.application.zones import measuring_zone
from app.modules.shift.domain.cupo_de_avisos import PARTE_PARA_NUEVOS, repartir_cupo
from app.modules.shift.domain.entities import Shift
from app.modules.shift.domain.tandas_de_avisos import SEPARACION_ENTRE_TANDAS
from app.modules.shift.domain.urgente import empieza_pronto

logger = logging.getLogger(__name__)


def _ahora() -> datetime:
    return datetime.now(timezone.utc)


# --- Qué dice cada aviso ------------------------------------------------------
#
# El dato antes que el adjetivo (voz de la app, 2026-11-28): qué puesto, cuándo,
# quién y cuánto paga. El día va siempre con la fecha: el aviso queda guardado y
# un «hoy» leído mañana diría otro día.


@dataclass(frozen=True)
class Avisados:
    """A cuántas personas distintas se les contó un aviso (las que abrieron la
    app en los últimos 14 días) y cuántas de ellas estaban «Disponible ahora»
    (ADR-0059)."""

    personas: int
    en_vivo: int


def _las_que_estan(cerca: "list[MatchResult] | None") -> "list[MatchResult]":
    """De las personas a las que les sale el aviso, las que abrieron la app en
    los últimos 14 días (ADR-0059): las que se le cuentan al comercio."""
    return [m for m in cerca or [] if m.activa]


def _cierre(urgente: bool) -> str:
    return "Si podés ir, postulate ahora." if urgente else "Si te sirve, postulate."


# Hasta cuántos km el aviso dice «cerca tuyo». El aviso llega hasta 40 km
# (`ESCALATION_RADIUS_KM`), y a 30 km «cerca» no es verdad: más lejos se dice a
# cuánto (repaso de geolocalización, 2026-12-28). Es el mismo corte que «Hay
# turno a la vuelta» en el Inicio (`A_LA_VUELTA_KM`, lib/inicio-estado.ts).
CERCA_TUYO_KM = 3.0


def _donde(match: "MatchResult | None") -> str:
    """Qué tan lejos le queda el turno a esta persona, como se dice en el
    aviso. La distancia es la que se midió para avisarle: desde donde está, si
    tiene «Disponible ahora», o desde la zona que eligió (ADR-0059)."""
    distancia = match.distance_km if match is not None else None
    if distancia is None:
        # Entró por la ciudad, sin punto contra el que medir.
        return "en tu zona"
    if distancia < CERCA_TUYO_KM:
        return "cerca tuyo"
    desde = "de donde estás" if match.is_live else "de tu zona"
    return f"a {round(distancia)} km {desde}"


def _texto_de_un_turno(
    shift: Shift, local: str, *, otra_vez: bool, donde: str = "cerca tuyo"
) -> tuple[str, str]:
    puesto = shift.title or shift.position.label
    que = f"{puesto} {format_dia_y_hora_art(shift.start_at)}"
    paga = f"paga {pesos(shift.pay_amount)} por {format_duracion(shift.end_at - shift.start_at)}"
    if shift.urgent:
        sigue = "todavía busca a alguien: " if otra_vez else ""
        return f"¡Urgente! {que}", f"{local} {sigue}{paga}, {donde}. {_cierre(True)}"
    if otra_vez:
        motivo = "Sigue libre" if shift.first_assigned_at is None else "Se liberó"
        return f"{motivo}: {que}", f"{local} {paga}, {donde}. {_cierre(False)}"
    return f"{que}, {donde}", f"{local} {paga}. {_cierre(False)}"


def _texto_de_un_evento(
    mine: list[Shift], local: str, *, otra_vez: bool, donde: str = "cerca tuyo"
) -> tuple[str, str]:
    """`mine`: los puestos del evento que le sirven a esta persona."""
    nombre = mine[0].event_name or mine[0].title or "Evento"
    puestos = "1 puesto" if len(mine) == 1 else f"{len(mine)} puestos"
    urgente = any(s.urgent for s in mine)
    if urgente:
        titulo = f"¡Urgente! Evento {nombre}: {puestos} {donde}"
    elif otra_vez:
        siguen = "sigue libre" if len(mine) == 1 else "siguen libres"
        titulo = f"Evento {nombre}: {siguen} {puestos} {donde}"
    else:
        titulo = f"Evento {nombre}: {puestos} {donde}"
    cuando = format_dia_y_hora_art(min(s.start_at for s in mine))
    todavia = "todavía " if otra_vez else ""
    return titulo, f"{local} {todavia}busca personal para {cuando}. {_cierre(urgente)}"


def _puestos(shifts: list[Shift]) -> str:
    """«Mozo/a, Bachero/a (2)»."""
    cuantos = Counter(s.position.label for s in shifts)
    return ", ".join(f"{p} ({n})" if n > 1 else p for p, n in cuantos.items())


def _texto_de_uno_empezado(
    shift: Shift, local: str, *, donde: str = "cerca tuyo"
) -> tuple[str, str]:
    """El turno ya empezó y se volvió a ofrecer (U080). Va el valor por hora: el
    total depende de cuándo llegue quien lo tome."""
    puesto = shift.title or shift.position.label
    por_hora = shift.hourly_pay_amount
    paga = (
        f"Paga {pesos(por_hora)} por hora, desde que llegás."
        if por_hora is not None
        else "Se paga desde que llegás."
    )
    return (
        f"¡Urgente! {puesto} para ahora, {donde}",
        f"{local} necesita cubrir {puesto} ya: el turno empezó y va hasta las "
        f"{to_art(shift.end_at):%H:%M}. {paga} Postulate ahora.",
    )


class TandasMixin:
    """Se mezcla en `ShiftService`: usa sus repositorios y sus pasos."""

    # Cuántos trabajadores reciben el aviso de turno nuevo. El tope existe
    # para que el aviso siga siendo señal y no ruido: si le llegara a todos,
    # el trabajador termina apagando las notificaciones y perdemos el canal
    # que sostiene la promesa de los 10 minutos.
    #
    # 20 desde el 2026-11-28 (antes 10; decisión de Julieta): en la beta hay
    # pocos turnos por día, así que el riesgo no es el ruido sino avisar a
    # pocos. Una cuarta parte del cupo va a gente nueva verificada
    # (`domain/cupo_de_avisos.py`). Revisarlo cuando haya volumen: si una
    # persona recibe más de cinco o seis avisos por día, bajarlo.
    NEARBY_NOTIFICATION_LIMIT = 20

    # Las tandas que siguen son más amplias: más gente y más lejos
    # (`ESCALATION_RADIUS_KM`, 40 km contra 25, los dos en el dominio de
    # matching). No hay registro de a quién se le avisó de qué turno, así que
    # se repite gente: por eso el texto dice que sigue libre.
    ESCALATION_NOTIFICATION_LIMIT = 40

    # --- Avisar ---------------------------------------------------------------

    async def _avisar_publicacion(self, shifts: list[Shift]) -> Avisados | None:
        """La primera tanda: un turno suelto o los puestos de un evento recién
        publicados, a quienes están más cerca. Deja en cada uno a cuánta gente
        le llegó (`notified_count`), que es lo que lee el comercio, y devuelve a
        cuántas personas distintas en total (`None` si no se pudo saber).

        Es el aviso que cierra el circuito del marketplace. Sin él, publicar no
        le avisaba a NADIE: el turno sólo se cubría si alguien abría la app
        justo en ese momento.

        Best-effort a propósito: que falle un aviso nunca puede impedir que un
        turno quede publicado (mismo contrato que el push en
        `NotificationRepository`)."""
        try:
            return await self._avisar_cerca(shifts)
        except Exception:
            logger.exception(
                "Aviso de turno nuevo: fallo inesperado, no se propaga (shift_ids=%s)",
                [str(s.id) for s in shifts],
            )
            return None

    async def _avisar_que_no_hay_gente(
        self, solos: list[Shift], *, de: list[Shift], dormidas: int = 0
    ) -> None:
        """Esta tanda salió a buscar para `de` y para `solos` no había a quién
        avisarle: la administración se entera en el momento y puede buscar por su
        lado. Uno por búsqueda y por día: reabrirse o cambiar la zona o el puesto
        arranca otra (`searching_since`). De un comercio de prueba no: nadie
        espera a esa persona.

        `dormidas`: a cuántas personas que no abren la app hace rato les llegó
        igual el aviso de esos turnos (ADR-0059). No cuentan como gente cerca,
        pero la administración tiene que leer lo que pasó."""
        if not solos or self._admin_alerts is None:
            return
        primero = solos[0]
        if await self.company_is_test_account(primero.company_id):
            return
        company = await self._companies.get_by_id(primero.company_id)
        local = (company.name if company is not None else None) or "Un comercio"
        cuando = format_dia_y_hora_art(min(s.start_at for s in solos))
        if len(de) == 1:
            titulo = f"No hay gente cerca para {primero.position.label}"
            mensaje = f"{local} busca a alguien para {cuando} y no encontramos a quién avisarle."
        else:
            titulo = f"No hay gente cerca para un evento de {local}"
            mensaje = (
                f"Es {cuando}. No encontramos a quién avisarle para: {_puestos(solos)}."
            )
        if dormidas:
            dias = SIN_ABRIR_LA_APP.days
            a_quienes = (
                "1 persona que no abre" if dormidas == 1 else f"{dormidas} personas que no abren"
            )
            mensaje += f" El aviso sólo le llegó a {a_quienes} la app hace más de {dias} días."
        busca_desde = max(
            (naive(s.searching_since) for s in solos if s.searching_since is not None),
            default=None,
        )
        await self._admin_alerts.send(
            AdminAlert(
                kind=AdminAlertKind.SIN_GENTE,
                title=titulo,
                message=mensaje,
                link="/admin/en-vivo?filtro=sin-gente",
                once=(
                    f"sin_gente:{(primero.event_id or primero.id).hex}"
                    + (f":{busca_desde:%H%M%S%f}" if busca_desde is not None else ""),
                    to_art(_ahora()).date(),
                ),
            )
        )

    async def _avisar_que_se_libero(self, shift: Shift) -> None:
        """Quien lo tenía lo dejó y todavía no empezó. Si no queda nadie más
        postulado no hay nada que esperar: la tanda sale en el momento. Si queda
        alguien, el comercio tiene a quién elegir y le da los 8 minutos, con el
        reloj. Best-effort, como la publicación."""
        try:
            if not await self._active_applicants(shift):
                ahora = _ahora()
                cuando = shift.proxima_tanda(ahora, sin_esperar=True)
                if cuando is not None and cuando <= naive(ahora):
                    await self._avisar_cerca([shift], amplia=True, otra_vez=True)
        except Exception:
            logger.exception(
                "Aviso de turno liberado: fallo inesperado, no se propaga (shift_id=%s)",
                shift.id,
            )
        notify_scheduler()

    async def _notify_reoffer(self, shift: Shift) -> None:
        """El aviso urgente de un turno reofrecido (U080): a quienes están
        cerca con el círculo amplio y a los favoritos, una vez por reapertura
        (lo llama el caso de uso que reabrió, que sólo puede pasar una vez por
        ciclo: la transición no se repite). Best-effort; también despierta al
        reloj: el plazo de «no cubierto» pasó a `end_at`."""
        try:
            await self._avisar_cerca([shift], amplia=True, reoffer=True)
        except Exception:
            logger.exception(
                "Turno reofrecido: fallo inesperado al avisar, no se propaga (shift_id=%s)",
                shift.id,
            )
        notify_scheduler()

    async def _avisar_cerca(
        self,
        shifts: list[Shift],
        *,
        amplia: bool = False,
        otra_vez: bool = False,
        reoffer: bool = False,
    ) -> Avisados | None:
        """Avisa de `shifts` (uno suelto o puestos de un mismo evento) a quienes
        están cerca: un solo aviso por persona, con todos los que le sirven
        (U086), que abre el primero. Si para alguno no había a quién, se entera
        la administración. Devuelve a cuántas personas distintas se les cuenta
        (`None` si no salió a buscar): el aviso le llega también a quien no
        abre la app hace rato, pero a esa no se la cuenta (ADR-0059).

        `amplia`: a más gente y más lejos. Se anota (`Shift.escalated_at`)
        después de saber a quiénes y antes de mandar nada: si falla la búsqueda
        se puede reintentar, y dos pasadas a la vez no avisan dos veces.
        `otra_vez`: el texto dice que sigue libre. `reoffer`: que ya empezó.

        Lanza lo que lance la base: el que llama decide si lo traga."""
        if self._candidates is None or not shifts:
            return None
        por_persona: dict[UUID, list[Shift]] = {}
        # Con qué medida entró cada persona: el aviso le dice a cuánto le queda.
        como_entro: dict[UUID, MatchResult] = {}
        alcance: dict[UUID, int] = {}
        # De esas personas, cuántas estaban «Disponible ahora» (ADR-0059).
        en_vivo: dict[UUID, int] = {}
        # Y a cuántas que no abren la app hace rato les llega además: no se
        # cuentan, pero el aviso les sale.
        dormidas: dict[UUID, int] = {}
        todas_las_dormidas: dict[UUID, set[UUID]] = {}
        # Entre todos los turnos, sin repetir: las que se cuentan y, de esas,
        # las disponibles ahora.
        contadas: set[UUID] = set()
        contadas_en_vivo: set[UUID] = set()
        for shift in shifts:
            cerca = await self._rank_nearby(shift, amplia=amplia, reoffer=reoffer)
            # Si no hay nadie en el círculo chico se mira más lejos en el
            # momento: dejarlo para dentro de 8 minutos no le sirve a nadie.
            # «Nadie» es nadie que esté: quien no abre la app hace rato recibe
            # el aviso, pero no alcanza para dar la zona por cubierta (ADR-0059).
            mas_lejos = amplia or not _las_que_estan(cerca)
            if mas_lejos and not amplia:
                cerca = await self._rank_nearby(shift, amplia=True)
            if mas_lejos and not await self._tomar_tanda_amplia(shift):
                continue
            if cerca is None:
                # No es que no haya nadie, y un 0 se lo diría al comercio y a la
                # administración.
                continue
            # Al comercio se le dice a cuántas personas que están les avisamos.
            estan = _las_que_estan(cerca)
            alcance[shift.id] = len(estan)
            en_vivo[shift.id] = sum(1 for m in estan if m.is_live)
            todas_las_dormidas[shift.id] = {m.user_id for m in cerca if not m.activa}
            dormidas[shift.id] = len(todas_las_dormidas[shift.id])
            contadas.update(m.user_id for m in estan)
            contadas_en_vivo.update(m.user_id for m in estan if m.is_live)
            for match in cerca:
                por_persona.setdefault(match.user_id, []).append(shift)
                # Los puestos de un evento son en el mismo lugar: vale la primera.
                como_entro.setdefault(match.user_id, match)
        if por_persona:
            company = await self._companies.get_by_id(shifts[0].company_id)
            local = (company.name if company is not None else None) or "Un local"
            avisos = []
            for user_id, mine in por_persona.items():
                donde = _donde(como_entro.get(user_id))
                if reoffer:
                    titulo, mensaje = _texto_de_uno_empezado(mine[0], local, donde=donde)
                elif len(alcance) > 1:
                    titulo, mensaje = _texto_de_un_evento(
                        mine, local, otra_vez=otra_vez, donde=donde
                    )
                else:
                    titulo, mensaje = _texto_de_un_turno(
                        mine[0], local, otra_vez=otra_vez, donde=donde
                    )
                avisos.append(
                    Notification(
                        user_id=user_id,
                        type=(
                            NotificationType.URGENT_SHIFT_NEARBY
                            if any(s.urgent for s in mine)
                            else NotificationType.NEW_SHIFT_NEARBY
                        ),
                        title=titulo,
                        message=mensaje,
                        # Al turno, no al Inicio: con el Inicio abierto un link
                        # a /feed no hacía nada y el turno no aparecía hasta
                        # recargar. En /turno/{id} la persona se postula.
                        link=f"/turno/{mine[0].id}",
                    )
                )
            await self._notifications.add_many(avisos)
        await self._shifts.record_notified(alcance, en_vivo, dormidas)
        for shift in shifts:
            # Lo mismo que quedó guardado: los números de la tanda que más alcanzó.
            if shift.id in alcance and (
                shift.notified_count is None or shift.notified_count < alcance[shift.id]
            ):
                shift.notified_count = alcance[shift.id]
                shift.notified_live_count = en_vivo[shift.id]
            if dormidas.get(shift.id, 0) > (shift.notified_dormant_count or 0):
                shift.notified_dormant_count = dormidas[shift.id]
        logger.info(
            "shift.notified",
            extra={
                "shift_ids": [str(shift_id) for shift_id in alcance],
                "people": len(por_persona),
                "counted": len(contadas),
                "wide": amplia,
                "again": otra_vez,
            },
        )
        solos = [s for s in shifts if alcance.get(s.id) == 0]
        await self._avisar_que_no_hay_gente(
            solos,
            de=shifts,
            dormidas=len(set().union(*(todas_las_dormidas.get(s.id, set()) for s in solos))),
        )
        return Avisados(personas=len(contadas), en_vivo=len(contadas_en_vivo))

    async def _tomar_tanda_amplia(self, shift: Shift) -> bool:
        ahora = _ahora()
        tomada = await self._shifts.mark_wide_notice(
            shift.id, ahora, previous=shift.escalated_at
        )
        if tomada:
            shift.escalated_at = ahora
        return tomada

    async def _rank_nearby(
        self, shift: Shift, *, amplia: bool, reoffer: bool = False
    ) -> list[MatchResult] | None:
        """A quiénes se les avisa de un turno: los mejor rankeados cerca, con el
        mismo ranking que ve el comercio en «candidatos», más sus favoritos.

        «Cerca» es un límite duro: `rank_candidates` deja afuera a quien está
        más lejos que el radio (o, sin distancia que medir, a quien no es de la
        ciudad del turno). El aviso dice «cerca tuyo» o a cuántos km: a alguien de otra
        provincia no se le manda, tampoco si es favorito. El turno se mide desde
        su zona o, si no tiene ninguna, desde el local del comercio
        (`measuring_zone`).

        No entra quien no lo puede tomar: ya tiene otro turno comprometido que
        se pisa con éste, o ya contestó sobre éste (se postuló, se retiró o lo
        tuvo y lo dejó). Uno que se reofrece sí les llega a los postulados: que
        empezó y hace falta ahora es una novedad. Se sacan antes del tope, así
        el lugar lo ocupa el que sigue.

        Vacío es que no hay a quién avisarle. `None`, que tampoco hace falta
        decir que no hay nadie: alguien se postuló y espera respuesta."""
        radio, tope = (
            (ESCALATION_RADIUS_KM, self.ESCALATION_NOTIFICATION_LIMIT)
            if amplia
            else (DEFAULT_MAX_RADIUS_KM, self.NEARBY_NOTIFICATION_LIMIT)
        )
        zone = await measuring_zone(shift, self._companies)
        # Arenero (ADR-0049): del turno de un comercio de prueba sólo se
        # avisa a trabajadores de prueba, y del de uno real sólo a reales.
        available = await self._candidates.list_available(
            shift.position,
            near=NearArea.around(zone.latitude, zone.longitude, radio),
            arenero=await self.company_is_test_account(shift.company_id),
            # A quien no abre la app hace rato el aviso le llega igual (ADR-0059):
            # es lo que la puede traer de vuelta. No se la cuenta, y entra al
            # cupo sólo si sobra lugar.
            incluir_inactivas=True,
        )
        if not zone.is_known:
            # Ni el turno ni el local dicen dónde es: no hay contra qué
            # medir y no se le avisa a nadie. Que quede a la vista.
            logger.warning(
                "shift.unplaced",
                extra={"shift_id": str(shift.id), "company_id": str(shift.company_id)},
            )
        # En un turno urgente (ADR-0060) el orden de a quién avisarle mira los
        # turnos que la persona terminó en ese puesto, no los años que declara.
        weights = DEFAULT_WEIGHTS
        if available and (shift.urgent or empieza_pronto(shift.start_at, _ahora())):
            weights = URGENTE_WEIGHTS
            terminados = await self._shifts.count_finished_by_workers(
                [c.profile_id for c in available],
                position=shift.position,
                company_id=shift.company_id,
            )
            available = [
                replace(c, turnos_en_el_puesto=terminados[c.profile_id].en_el_puesto)
                if c.profile_id in terminados
                else c
                for c in available
            ]
        ranked = rank_candidates(
            available,
            ShiftRequirement(
                position=shift.position,
                latitude=zone.latitude,
                longitude=zone.longitude,
                city=zone.city,
            ),
            weights,
            max_radius_km=radio,
        )
        postulaciones = await self._applications.list_by_shift(shift.id)
        espera_alguien = any(a.status == ApplicationStatus.PENDIENTE for a in postulaciones)
        if ranked:
            no_pueden = {
                a.worker_profile_id
                for a in postulaciones
                if not reoffer or a.status == ApplicationStatus.DESASIGNADA
            } | await self._shifts.busy_worker_ids([m.profile_id for m in ranked], shift)
            ranked = [m for m in ranked if m.profile_id not in no_pueden]
        if not ranked:
            return None if espera_alguien else []
        # Los favoritos del comercio entran siempre, además del tope: son
        # los que ya le resolvieron un turno, y el que más chances tiene
        # de cubrir el próximo rápido es alguien que ya conoce el local
        # (en Instawork y Brigad, el 85–93% de los comercios repite
        # trabajador). Sin esto, un favorito que no quedaba entre los
        # mejores rankeados ni se enteraba. No hay ventana exclusiva para
        # ellos a propósito: demoraría el aviso al resto y va contra los
        # 10 minutos. Siguen pasando por `rank_candidates`, así que un
        # favorito que no está disponible, no tiene el puesto o está
        # fuera del radio no recibe nada. Es la única forma en que marcar
        # favorito afecta algo: el ranking y la reputación siguen sin leerlo.
        favorite_ids = (
            await self._favorites.list_worker_ids_by_company(shift.company_id)
            if self._favorites is not None
            else set()
        )
        todas = [m for m in ranked if m.profile_id not in favorite_ids]
        # El cupo es primero de quien está. Quien no abre la app hace rato
        # ocupa los lugares que sobren, en su orden.
        resto = [m for m in todas if m.activa]
        dormidas = [m for m in todas if not m.activa]
        verificados: set[UUID] = set()
        nuevos = [m.user_id for m in resto if m.events_completed == 0]
        if (
            len(resto) > tope
            and tope // PARTE_PARA_NUEVOS > 0
            and nuevos
            and self._identity_verified is not None
        ):
            # Sólo si el tope corta a alguien y hay lugares que reservar: una
            # consulta, y sólo por la gente nueva. Si falla, el aviso sale
            # igual por ranking: no puede caerse por esto.
            try:
                verificados = await self._identity_verified(nuevos)
            except Exception:
                logger.exception(
                    "Cupo de avisos: no se pudo leer quién está verificado; "
                    "se avisa por ranking (shift_id=%s)",
                    shift.id,
                )
        con_cupo = repartir_cupo(resto, tope, verificados)
        return (
            [m for m in ranked if m.profile_id in favorite_ids]
            + con_cupo
            + dormidas[: max(tope - len(con_cupo), 0)]
        )

    # --- Mientras sigue sin nadie (lo llama el reloj) -------------------------

    async def publicaciones_buscando(self) -> list[list[Shift]]:
        """Los turnos publicados que siguen sin nadie, juntos los de un mismo
        evento: a quien le sirve más de un puesto le llega un solo aviso (U086).
        Sin scoping por comercio: los recorre el reloj."""
        sueltos: list[list[Shift]] = []
        eventos: dict[UUID, list[Shift]] = {}
        for shift in await self._shifts.list_still_searching(_ahora()):
            if shift.event_id is None:
                sueltos.append([shift])
            else:
                eventos.setdefault(shift.event_id, []).append(shift)
        return [*sueltos, *eventos.values()]

    async def seguir_buscando(self, shifts: list[Shift]) -> datetime | None:
        """Una publicación que sigue sin nadie: marca urgente lo que ya empieza
        pronto y, si toca, manda otra tanda de avisos. Devuelve cuándo hay que
        volver a mirarla, o `None` si no queda nada por hacer."""
        ahora = _ahora()
        if any(_toca_algo(s, ahora) for s in shifts):
            # Entre que el reloj los listó y ahora pudo cambiar algo: se decide
            # sobre lo último.
            shifts = [await self.get_shift(s.id) for s in shifts]
            for shift in shifts:
                if shift.marcar_urgente(ahora):
                    await self._shifts.update(shift)
                    logger.info("shift.urgent", extra={"shift_id": str(shift.id)})
            salen = _los_que_salen_ahora(shifts, ahora)
            await self._avisar_cerca(salen, amplia=True, otra_vez=True)
        return min(
            (
                cuando
                for s in shifts
                for cuando in (s.proxima_tanda(ahora), s.pasa_a_urgente)
                if cuando is not None
            ),
            default=None,
        )


def _toca_algo(shift: Shift, ahora: datetime) -> bool:
    return any(
        cuando is not None and cuando <= naive(ahora)
        for cuando in (shift.proxima_tanda(ahora), shift.pasa_a_urgente)
    )


def _los_que_salen_ahora(shifts: list[Shift], ahora: datetime) -> list[Shift]:
    """Los que tienen una tanda para mandar y, con ellos, los del mismo evento a
    los que les toca pronto: dos avisos seguidos por el mismo evento son uno de
    más. Vacío si a ninguno le toca ya."""
    con_tanda = [(s, cuando) for s in shifts if (cuando := s.proxima_tanda(ahora)) is not None]
    if not any(cuando <= naive(ahora) for _, cuando in con_tanda):
        return []
    return [s for s, cuando in con_tanda if cuando <= naive(ahora) + SEPARACION_ENTRE_TANDAS]
