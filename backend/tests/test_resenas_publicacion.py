"""Una reseña se publica cuando calificaron los dos, o al cerrar el plazo.

Auditoría antes de la beta, S5 (decisión de Abril, 2026-12-29): hasta acá la
reseña se le mostraba a quien la recibía en el momento, que la leía y recién
ahí escribía la suya, cuando quisiera. Ahora:

- un turno se califica hasta 14 días después de su horario de fin;
- la reseña se le muestra a quien la recibe, y entra en su promedio, cuando
  las dos partes calificaron o cuando cierra ese plazo.

El turno de estas pruebas termina el 29/6/2026 a las 03:00 (UTC), así que su
plazo cierra el 13/7 a las 03:00.
"""

from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.modules.review.infrastructure.models import ReviewModel
from app.modules.review.infrastructure.publicacion import run_review_publication
from tests.conftest import make_admin
from tests.test_review import _shift_at_status

pytestmark = pytest.mark.asyncio

API = "/api/v1"
CIERRE = datetime(2026, 7, 13, 3, 0, tzinfo=UTC)
DENTRO_DEL_PLAZO = datetime(2026, 7, 1, 12, 0, tzinfo=UTC)
PASADO_EL_PLAZO = datetime(2026, 7, 13, 3, 1, tzinfo=UTC)


@pytest.fixture(autouse=True)
def reloj(monkeypatch):
    """El reloj del plazo, que cada prueba mueve con `reloj(...)`."""

    def poner(cuando: datetime) -> None:
        monkeypatch.setattr(
            "app.modules.review.application.services._ahora", lambda: cuando
        )

    poner(DENTRO_DEL_PLAZO)
    return poner


def _instante(iso: str) -> datetime:
    """La fecha de una respuesta, en UTC (SQLite las devuelve sin zona)."""
    leida = datetime.fromisoformat(iso)
    return leida if leida.tzinfo else leida.replace(tzinfo=UTC)


async def _calificar(client, shift_id, headers, rating, comment=None):
    return await client.post(
        f"{API}/reviews/shifts/{shift_id}",
        headers=headers,
        json={"rating": rating, "comment": comment},
    )


async def _avisos_de_resena(client, headers) -> list[dict]:
    avisos = (await client.get(f"{API}/notifications", headers=headers)).json()
    return [a for a in avisos if a["type"] == "review_received"]


async def test_una_resena_sola_no_se_le_muestra_a_quien_la_recibe(client: AsyncClient):
    shift_id, comercio, persona, perfil_id = await _shift_at_status(
        client, "pub_emp1@staffya.com", "pub_w1@staffya.com", "finalizado"
    )

    enviada = await _calificar(client, shift_id, comercio, 1, "Llegó tarde y se fue antes")
    assert enviada.status_code == 201, enviada.text
    assert enviada.json()["published_at"] is None
    assert _instante(enviada.json()["window_closes_at"]) == CIERRE

    # Quien la recibió no la ve por ningún lado, ni le movió el promedio.
    assert (await client.get(f"{API}/reviews/received", headers=persona)).json() == []
    assert (await client.get(f"{API}/reviews/shifts/{shift_id}", headers=persona)).json() == []
    assert (await client.get(f"{API}/reviews/workers/{perfil_id}", headers=comercio)).json() == []
    assert (await client.get(f"{API}/workers/me/profile", headers=persona)).json()["rating"] == 0.0

    # Sabe que la calificaron y cómo verla, sin la nota ni el comentario.
    [aviso] = await _avisos_de_resena(client, persona)
    assert aviso["title"] == "Te dejaron una reseña"
    assert aviso["message"] == (
        "Calificá vos también para verla. Si no, se publica el 13/7, cuando cierra el plazo."
    )
    assert aviso["link"] == "/my-shifts"

    # Quien la escribió sí ve la suya.
    [propia] = (await client.get(f"{API}/reviews/shifts/{shift_id}", headers=comercio)).json()
    assert propia["rating"] == 1
    assert propia["published_at"] is None


async def test_cuando_califican_los_dos_se_publican_juntas(client: AsyncClient):
    shift_id, comercio, persona, perfil_id = await _shift_at_status(
        client, "pub_emp2@staffya.com", "pub_w2@staffya.com", "pagado"
    )
    await _calificar(client, shift_id, persona, 3, "Pagaron tarde")
    # El aviso a quien todavía no calificó lo lleva adonde se califica.
    [pendiente] = await _avisos_de_resena(client, comercio)
    assert pendiente["link"] == "/shifts"

    segunda = await _calificar(client, shift_id, comercio, 5, "Excelente")

    assert segunda.status_code == 201, segunda.text
    assert segunda.json()["published_at"] is not None
    # Cada uno ve la que recibió, y los dos promedios se movieron juntos.
    [de_la_persona] = (await client.get(f"{API}/reviews/received", headers=comercio)).json()
    [del_comercio] = (await client.get(f"{API}/reviews/received", headers=persona)).json()
    assert (de_la_persona["rating"], del_comercio["rating"]) == (3, 5)
    assert len((await client.get(f"{API}/reviews/shifts/{shift_id}", headers=persona)).json()) == 2
    assert len((await client.get(f"{API}/reviews/workers/{perfil_id}", headers=comercio)).json()) == 1
    assert (await client.get(f"{API}/workers/me/profile", headers=persona)).json()["rating"] == 5.0
    assert (await client.get(f"{API}/companies/me/profile", headers=comercio)).json()["rating"] == 3.0

    # A quien calificó primero se le avisa que ya puede verla. A quien acaba
    # de calificar se lo dice la pantalla: no recibe un aviso más.
    assert [a["title"] for a in await _avisos_de_resena(client, persona)] == [
        "Ya podés ver tu reseña"
    ]
    assert [a["title"] for a in await _avisos_de_resena(client, comercio)] == [
        "Te dejaron una reseña"
    ]


async def test_pasado_el_plazo_ya_no_se_califica(client: AsyncClient, reloj):
    shift_id, comercio, persona, _ = await _shift_at_status(
        client, "pub_emp3@staffya.com", "pub_w3@staffya.com", "finalizado"
    )
    reloj(CIERRE)
    en_el_ultimo_minuto = await _calificar(client, shift_id, comercio, 4)
    reloj(PASADO_EL_PLAZO)

    tarde = await _calificar(client, shift_id, persona, 1, "Me entero ahora")
    de_nuevo = await _calificar(client, shift_id, comercio, 5)

    assert en_el_ultimo_minuto.status_code == 201, en_el_ultimo_minuto.text
    assert tarde.status_code == 409, tarde.text
    assert tarde.json()["detail"]["code"] == "plazo_para_calificar_cerrado"
    assert "14 días" in tarde.json()["detail"]["message"]
    # Quien ya calificó sigue leyendo que ya calificó, no que cerró el plazo.
    assert de_nuevo.status_code == 409
    assert "Ya calificaste" in de_nuevo.json()["detail"]


async def test_al_cerrar_el_plazo_la_resena_se_publica_sola(
    client: AsyncClient, session_factory: async_sessionmaker
):
    shift_id, comercio, persona, perfil_id = await _shift_at_status(
        client, "pub_emp4@staffya.com", "pub_w4@staffya.com", "finalizado"
    )
    await _calificar(client, shift_id, comercio, 4, "Muy prolija")

    # Antes del cierre la pasada no publica nada y dice cuándo volver.
    proxima = await run_review_publication(
        sessions=session_factory, now=CIERRE - timedelta(minutes=1)
    )
    assert proxima == CIERRE.replace(tzinfo=None)
    assert (await client.get(f"{API}/reviews/received", headers=persona)).json() == []

    proxima = await run_review_publication(sessions=session_factory, now=CIERRE)

    assert proxima is None
    [recibida] = (await client.get(f"{API}/reviews/received", headers=persona)).json()
    assert recibida["comment"] == "Muy prolija"
    assert len((await client.get(f"{API}/reviews/workers/{perfil_id}", headers=comercio)).json()) == 1
    assert (await client.get(f"{API}/workers/me/profile", headers=persona)).json()["rating"] == 4.0
    avisos = {a["title"]: a["message"] for a in await _avisos_de_resena(client, persona)}
    assert set(avisos) == {"Te dejaron una reseña", "Ya podés ver tu reseña"}
    assert "Cerró el plazo" in avisos["Ya podés ver tu reseña"]

    # Otra pasada no la publica ni la avisa de nuevo.
    await run_review_publication(sessions=session_factory, now=CIERRE + timedelta(days=1))
    assert len(await _avisos_de_resena(client, persona)) == 2


async def _dejar_sin_publicar(session_factory, shift_id: str, **valores) -> None:
    async with session_factory() as session:
        await session.execute(
            update(ReviewModel)
            .where(ReviewModel.shift_id == UUID(shift_id))
            .values(published_at=None, **valores)
        )
        await session.commit()


async def test_dos_envios_a_la_vez_que_no_se_vieron_se_publican_en_la_pasada(
    client: AsyncClient, session_factory: async_sessionmaker
):
    """Si las dos reseñas se guardan en el mismo instante, ninguna de las dos
    ve a la otra y quedarían sin publicar hasta el cierre. La pasada las toma
    aunque el plazo siga abierto."""
    shift_id, comercio, persona, _ = await _shift_at_status(
        client, "pub_emp5@staffya.com", "pub_w5@staffya.com", "finalizado"
    )
    await _calificar(client, shift_id, comercio, 5)
    await _calificar(client, shift_id, persona, 4)
    await _dejar_sin_publicar(session_factory, shift_id)
    assert (await client.get(f"{API}/reviews/received", headers=persona)).json() == []

    await run_review_publication(sessions=session_factory, now=DENTRO_DEL_PLAZO)

    assert len((await client.get(f"{API}/reviews/received", headers=persona)).json()) == 1
    assert len((await client.get(f"{API}/reviews/received", headers=comercio)).json()) == 1


async def test_una_resena_guardada_por_la_version_anterior_tambien_se_publica(
    client: AsyncClient, session_factory: async_sessionmaker
):
    """Durante un despliegue la versión anterior de la app puede guardar una
    reseña sin cierre de plazo: se cuenta desde que se escribió."""
    shift_id, comercio, persona, _ = await _shift_at_status(
        client, "pub_emp6@staffya.com", "pub_w6@staffya.com", "finalizado"
    )
    await _calificar(client, shift_id, comercio, 5)
    escrita = datetime(2026, 7, 1, 12, 0, tzinfo=UTC)
    await _dejar_sin_publicar(session_factory, shift_id, window_closes_at=None, created_at=escrita)

    await run_review_publication(sessions=session_factory, now=escrita + timedelta(days=13))
    assert (await client.get(f"{API}/reviews/received", headers=persona)).json() == []

    await run_review_publication(sessions=session_factory, now=escrita + timedelta(days=14))
    assert len((await client.get(f"{API}/reviews/received", headers=persona)).json()) == 1


async def test_el_turno_cerrado_dice_hasta_cuando_se_califica(client: AsyncClient):
    shift_id, comercio, persona, _ = await _shift_at_status(
        client, "pub_emp7@staffya.com", "pub_w7@staffya.com", "finalizado"
    )
    await _calificar(client, shift_id, comercio, 5)

    [del_comercio] = (await client.get(f"{API}/shifts/me", headers=comercio)).json()
    de_la_persona = next(
        s
        for s in (await client.get(f"{API}/shifts/mine", headers=persona)).json()
        if s["id"] == shift_id
    )

    assert _instante(del_comercio["review_closes_at"]) == CIERRE
    assert _instante(de_la_persona["review_closes_at"]) == CIERRE
    assert del_comercio["my_review"]["published_at"] is None
    assert _instante(del_comercio["my_review"]["window_closes_at"]) == CIERRE


async def test_un_turno_sin_cerrar_no_dice_plazo_para_calificar(client: AsyncClient):
    comercio = (
        await _shift_at_status(client, "pub_emp8@staffya.com", "pub_w8@staffya.com", "finalizado")
    )[1]
    creado = await client.post(
        f"{API}/shifts",
        headers=comercio,
        json={
            "position": "mozo",
            "quantity": 1,
            "start_at": "2026-08-01T20:00:00",
            "end_at": "2026-08-02T03:00:00",
            "pay_amount": "70000.00",
            "city": "Palermo",
        },
    )
    assert creado.status_code == 201, creado.text
    assert creado.json()["review_closes_at"] is None


async def test_la_administracion_ve_si_una_resena_todavia_no_se_publico(
    client: AsyncClient, session_factory: async_sessionmaker
):
    shift_id, comercio, persona, _ = await _shift_at_status(
        client, "pub_emp9@staffya.com", "pub_w9@staffya.com", "finalizado"
    )
    enviada = (await _calificar(client, shift_id, comercio, 2)).json()
    admin = await make_admin(client, session_factory, "pub_admin9@staffya.com")

    [ficha] = (
        await client.get(
            f"{API}/admin/users/{enviada['reviewee_user_id']}/reviews", headers=admin
        )
    ).json()
    assert ficha["published_at"] is None

    await _calificar(client, shift_id, persona, 5)
    [ficha] = (
        await client.get(
            f"{API}/admin/users/{enviada['reviewer_user_id']}/reviews",
            headers=admin,
            params={"limit": 1},
        )
    ).json()
    assert ficha["published_at"] is not None


async def test_las_resenas_de_antes_de_la_regla_siguen_publicadas(
    client: AsyncClient, session_factory: async_sessionmaker
):
    """La migración 0091 deja publicadas las que ya existían, con su fecha de
    creación y sin cierre de plazo: se siguen viendo y contando."""
    shift_id, comercio, persona, _ = await _shift_at_status(
        client, "pub_emp10@staffya.com", "pub_w10@staffya.com", "finalizado"
    )
    await _calificar(client, shift_id, comercio, 5)
    async with session_factory() as session:
        await session.execute(
            update(ReviewModel)
            .where(ReviewModel.shift_id == UUID(shift_id))
            .values(published_at=ReviewModel.created_at, window_closes_at=None)
        )
        await session.commit()
        guardada = (await session.execute(select(ReviewModel))).scalars().one()
        assert guardada.published_at is not None

    assert len((await client.get(f"{API}/reviews/received", headers=persona)).json()) == 1
    # Y la otra parte, al calificar, se publica en el momento.
    segunda = await _calificar(client, shift_id, persona, 4)
    assert segunda.json()["published_at"] is not None


async def test_descargar_mis_datos_no_adelanta_una_resena_sin_publicar(
    client: AsyncClient, session_factory, reloj
):
    """La exportación era otra puerta: traía la nota y el comentario de una
    reseña recibida antes de que la persona calificara."""
    shift_id, comercio, persona, _ = await _shift_at_status(
        client, "pub_emp_exp@staffya.com", "pub_w_exp@staffya.com", "finalizado"
    )
    await _calificar(client, shift_id, comercio, 1, "Llegó tarde y se fue antes")

    exportar = f"{API}/auth/me/export"
    de_la_persona = (await client.get(exportar, headers=persona)).json()
    assert de_la_persona.get("resenas_que_recibiste", []) == []
    # Quien la escribió sí se lleva la suya.
    del_comercio = (await client.get(exportar, headers=comercio)).json()
    assert [r["puntaje"] for r in del_comercio["resenas_que_dejaste"]] == [1]

    # Publicada (cerró el plazo), ya va en la exportación de quien la recibió.
    await run_review_publication(sessions=session_factory, now=PASADO_EL_PLAZO)
    de_la_persona = (await client.get(exportar, headers=persona)).json()
    assert [r["comentario"] for r in de_la_persona["resenas_que_recibiste"]] == [
        "Llegó tarde y se fue antes"
    ]
