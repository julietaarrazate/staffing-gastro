"""El panel del comercio no esconde turnos (auditoría previa a la beta, punto 10).

`GET /shifts/me` traía los últimos 50 creados: con un evento de 50 mozos, el turno
confirmado para mañana, cargado antes, desaparecía sin que nada lo dijera. Ahora
los activos van todos y por fecha; `limit` y `offset` son del historial.
"""

from datetime import datetime, timedelta, timezone
from uuid import UUID

from httpx import AsyncClient
from sqlalchemy import insert, select

from app.modules.review.infrastructure.models import ReviewModel
from app.modules.shift.domain.value_objects import HISTORY_STATUSES, ShiftStatus
from app.modules.shift.infrastructure.models import ShiftModel
from tests._plazos import API, comercio, publicado

DIA = timedelta(days=1)


async def _sumar(session_factory, molde: str, filas: list[dict]) -> list[str]:
    """Copia el turno `molde` con otros datos, directo en la base: cien turnos
    por la API tardarían un minuto y no prueban nada más."""
    async with session_factory() as session:
        turno = (
            await session.execute(select(ShiftModel).where(ShiftModel.id == UUID(molde)))
        ).scalar_one()
        base = {
            c.key: getattr(turno, c.key)
            for c in ShiftModel.__mapper__.column_attrs
            if c.key not in ("id", "created_at", "updated_at")
        }
        ids = []
        for i, fila in enumerate(filas):
            empieza = fila.pop("empieza")
            nuevo = UUID(int=UUID(molde).int ^ (i + 1 + fila.pop("tanda", 0) * 1000))
            await session.execute(
                insert(ShiftModel).values(
                    {
                        **base,
                        "id": nuevo,
                        "start_at": empieza,
                        "end_at": empieza + timedelta(hours=5),
                        "created_at": datetime.now(timezone.utc) + timedelta(seconds=i),
                        **fila,
                    }
                )
            )
            ids.append(str(nuevo))
        await session.commit()
    return ids


async def _panel(client: AsyncClient, headers, **params) -> list[dict]:
    resp = await client.get(f"{API}/shifts/me", headers=headers, params=params)
    assert resp.status_code == 200, resp.text
    return resp.json()


async def test_con_un_evento_enorme_el_turno_de_manana_sigue_en_el_panel(
    client: AsyncClient, session_factory
):
    duenio = await comercio(client, "panel_a@staffya.com")
    manana = await publicado(client, duenio, en=DIA)
    ahora = datetime.now(timezone.utc)
    evento = await _sumar(
        session_factory, manana, [{"empieza": ahora + 10 * DIA} for _ in range(120)]
    )
    ids = [t["id"] for t in await _panel(client, duenio)]
    assert ids[0] == manana
    assert set(ids) == {manana, *evento}


async def test_los_activos_van_por_fecha_y_despues_el_historial_de_a_paginas(
    client: AsyncClient, session_factory
):
    duenio = await comercio(client, "panel_b@staffya.com")
    en_dos_dias = await publicado(client, duenio, en=2 * DIA)
    ahora = datetime.now(timezone.utc)
    [por_pagar, borrador, en_cinco] = await _sumar(
        session_factory,
        en_dos_dias,
        [
            {"empieza": ahora - 200 * DIA, "status": ShiftStatus.FINALIZADO.value},
            {"empieza": ahora + 3 * DIA, "status": ShiftStatus.BORRADOR.value},
            {"empieza": ahora + 5 * DIA},
        ],
    )
    cerrados = await _sumar(
        session_factory,
        en_dos_dias,
        [
            {
                "tanda": 1,
                "empieza": ahora - (i + 1) * DIA,
                "status": sorted(s.value for s in HISTORY_STATUSES)[i % 3],
            }
            for i in range(7)
        ],
    )
    activos = [por_pagar, en_dos_dias, borrador, en_cinco]

    async def ids(**params) -> list[str]:
        return [t["id"] for t in await _panel(client, duenio, **params)]

    # Uno que falta pagar es activo aunque sea de hace seis meses.
    assert await ids(limit=3) == activos + cerrados[:3]
    assert await ids(limit=3, offset=3) == cerrados[3:6]
    assert await ids(limit=3, offset=6) == cerrados[6:]
    assert await ids(limit=3, offset=9) == []
    assert await ids() == activos + cerrados


async def test_cancelado_con_la_persona_en_el_local_es_activo_hasta_que_se_pague(
    client: AsyncClient, session_factory
):
    duenio = await comercio(client, "panel_c@staffya.com")
    molde = await publicado(client, duenio, en=2 * DIA)
    hace_un_mes = datetime.now(timezone.utc) - 30 * DIA
    cancelado = {
        "empieza": hace_un_mes,
        "status": ShiftStatus.CANCELADO.value,
        "check_in_at": hace_un_mes,
    }
    [sin_pagar, pagado, dijo_que_cobro, nadie_llego] = await _sumar(
        session_factory,
        molde,
        [
            dict(cancelado),
            {**cancelado, "paid_at": hace_un_mes},
            {**cancelado, "worker_confirmed_paid_at": hace_un_mes},
            {**cancelado, "check_in_at": None},
        ],
    )
    activos = [t["id"] for t in await _panel(client, duenio, limit=1)][:-1]
    assert activos == [sin_pagar, molde]
    historial = [t["id"] for t in await _panel(client, duenio)][2:]
    assert set(historial) == {pagado, dijo_que_cobro, nadie_llego}


async def test_un_evento_con_algo_pendiente_viaja_entero(
    client: AsyncClient, session_factory
):
    """«3/5 cubiertos» se cuenta en la pantalla con los puestos que llegaron."""
    duenio = await comercio(client, "panel_g@staffya.com")
    molde = await publicado(client, duenio, en=2 * DIA)
    ahora = datetime.now(timezone.utc)
    pagado = ShiftStatus.PAGADO.value
    abierto, cerrado = UUID(int=71), UUID(int=72)
    mixto = await _sumar(
        session_factory,
        molde,
        [
            {"empieza": ahora - 90 * DIA, "event_id": abierto, "status": estado}
            for estado in (ShiftStatus.FINALIZADO.value, pagado, ShiftStatus.CANCELADO.value)
        ],
    )
    sueltos = await _sumar(
        session_factory,
        molde,
        [
            {
                "tanda": 1,
                "empieza": ahora - (i + 1) * DIA,
                "status": pagado,
                "event_id": cerrado if i == 1 else None,
            }
            for i in range(4)
        ],
    )

    async def ids(**params) -> list[str]:
        return [t["id"] for t in await _panel(client, duenio, **params)]

    primera = await ids(limit=2)
    assert set(primera[:3]) == set(mixto) and primera[3] == molde
    # Los del evento no ocupan lugar en las páginas ni se repiten.
    assert primera[4:] == sueltos[:2]
    assert await ids(limit=2, offset=2) == sueltos[2:]


async def test_trae_la_resena_que_ya_dejo_el_comercio(client: AsyncClient, session_factory):
    duenio = await comercio(client, "panel_h@staffya.com")
    ajeno = await comercio(client, "panel_i@staffya.com")
    yo, otra = [
        UUID((await client.get(f"{API}/auth/me", headers=quien)).json()["id"])
        for quien in (duenio, ajeno)
    ]
    molde = await publicado(client, duenio, en=2 * DIA)
    hace_poco = datetime.now(timezone.utc) - 3 * DIA
    cerrados = await _sumar(
        session_factory,
        molde,
        [{"empieza": hace_poco, "status": ShiftStatus.PAGADO.value} for _ in range(3)],
    )
    async with session_factory() as session:
        # La otra parte también calificó el segundo: no es la mía.
        for turno, quien, a_quien, nota in (
            (cerrados[0], yo, otra, 5),
            (cerrados[1], otra, yo, 1),
        ):
            session.add(
                ReviewModel(
                    shift_id=UUID(turno),
                    reviewer_user_id=quien,
                    reviewee_user_id=a_quien,
                    rating=nota,
                    comment="Bien",
                )
            )
        await session.commit()
    por_id = {t["id"]: t["my_review"] for t in await _panel(client, duenio)}
    assert por_id == {
        molde: None,
        # Todavía sin publicar: la otra parte no calificó ese turno.
        cerrados[0]: {
            "rating": 5,
            "comment": "Bien",
            "comment_hidden": False,
            "published_at": None,
            # La fila de esta prueba se guardó a mano, sin fecha de cierre.
            "window_closes_at": None,
        },
        cerrados[1]: None,
        cerrados[2]: None,
    }


async def test_el_panel_es_solo_de_quien_lo_mira(client: AsyncClient):
    uno = await comercio(client, "panel_d@staffya.com")
    otro = await comercio(client, "panel_e@staffya.com")
    await publicado(client, uno, en=DIA)
    assert await _panel(client, otro) == []


async def test_el_asistente_cuenta_todos_los_que_faltan_cubrir(
    client: AsyncClient, session_factory
):
    """«¿Cuántos turnos sin cubrir tengo?» miraba los últimos 200 creados."""
    from app.modules.assistant.application.services import AssistantService
    from app.modules.shift.infrastructure.repositories import SqlAlchemyShiftRepository

    duenio = await comercio(client, "panel_f@staffya.com")
    manana = await publicado(client, duenio, en=DIA)
    ahora = datetime.now(timezone.utc)
    await _sumar(session_factory, manana, [{"empieza": ahora + 9 * DIA} for _ in range(210)])
    async with session_factory() as session:
        shifts = SqlAlchemyShiftRepository(session)
        de_quien = (await shifts.get_by_id(UUID(manana))).company_id
        asistente = AssistantService(shifts=shifts, applications=None, query_log=None)
        assert (await asistente.summarize_shifts(de_quien, "sin_cubrir")).count == 211
