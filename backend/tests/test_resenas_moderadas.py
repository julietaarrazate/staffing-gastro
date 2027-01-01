"""El comentario de una reseña (auditoría previa a la beta, punto 12).

Pasa por un filtro parecido al del chat y, si igual se cuela algo, la
administración lo oculta. La nota no cambia nunca.
"""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import update

from app.modules.review.domain.comment_policy import verificar_comentario
from app.modules.review.domain.exceptions import CommentNotAllowedError
from app.modules.review.infrastructure.models import ReviewModel
from app.modules.review.infrastructure.publicacion import run_review_publication
from tests.conftest import make_admin
from tests.test_baja_y_exportacion import EXPORT
from tests.test_review import _shift_at_status

API = "/api/v1"
ADMIN = "moderacion@oido.com.ar"


@pytest.mark.parametrize(
    "texto",
    [
        "Excelente, muy puntual.",
        "Avisó por WhatsApp que llegaba tarde.",
        "Pagó por adelantado, un lujo.",
        "Pagaron $45.000 en el acto. Turno de 19.30 a 01.30.",
        "Trabajé el 20/12/2026 en Av. Corrientes 1234, mesas 10 11 12 13 14.",
        "Atendió las mesas 101 102 103 104 sin problema.",
        "Le tocaron las mesas 11 12 13 14 15 y sacó todo.",
        "Me gritaron toda la noche y no me dieron de comer.",
        "La vajilla negra de la mesa 4 estaba rota. El trato, malísimo.",
        "Volvería. 10 puntos!!! 👏",
        "Muy bueno.es puntual y buen trabajo . Es para volver a llamar",
        "Trabajé con una cafetera vieja de mierda y un horno viejo de mierda.",
        "No contestó mi WhatsApp: me dejó esperando. Me pidió el documento a las 12.",
        "Me hicieron firmar un documento el 24-12-2026 que decía 12 000 000 de pesos.",
        "Su Instagram dice que es un bar tranquilo: no lo es.",
    ],
)
def test_contar_lo_que_paso_se_puede(texto: str):
    verificar_comentario(texto)


@pytest.mark.parametrize(
    ("texto", "motivo"),
    [
        ("Mi número: 11 55 55 44 44", "contacto"),
        ("15 44 44 33 33", "contacto"),
        ("+54 9 11 55 55 44 44", "contacto"),
        ("11 5555 12 34", "contacto"),
        ("11   5555   1234", "contacto"),
        ("11 - 5555 - 1234", "contacto"),
        ("11 5555 1234", "contacto"),
        ("15 4444 3333", "contacto"),
        ("+54 9 11 5555 1234", "contacto"),
        # La excepción de las mesas es angosta: en orden, cortos y sin nada atrás.
        ("Mesas 11 55 55 44 44", "contacto"),
        ("mesas 101 102 103 104 5555 1234", "contacto"),
        ("mesas 115 555 123 456 789", "contacto"),
        ("Llamala al 11 2345 6789", "contacto"),
        ("Escribime a ana.paz@gmail.com", "contacto"),
        ("Buscame como @anapaz en insta", "contacto"),
        ("Es Ana Paz, DNI 30.123.456", "contacto"),
        ("DNI n° 30 123 456", "contacto"),
        ("Su documento es 30.123.456", "contacto"),
        ("CUIT 20-30123456-7", "contacto"),
        ("Mi insta es juanperez", "contacto"),
        ("Mi IG: juanperez", "contacto"),
        ("Mi insta, es juanperez", "contacto"),
        ("Insta: juanperez", "contacto"),
        ("Documento n° 30123456", "contacto"),
        ("Mirá www.otrabolsa.com.ar", "link"),
        ("Está todo en bit . ly/abc", "link"),
        ("Entrá a otrabolsa.es", "link"),
        ("Mirá www.otrabolsa.es ahora", "link"),
        ("Sos un hijo de puta", "contenido"),
        ("Negro de mierda", "contenido"),
        ("Negrooo de mierdaaa", "contenido"),
        ("Viejooo de  mierda", "contenido"),
        ("Son unos bolivianos de mierda", "contenido"),
        ("El dueño es un viejo de mierda", "contenido"),
        ("Pésimo. Gorda de mierda", "contenido"),
        ("Te voy a matar", "contenido"),
    ],
)
def test_lo_que_no_va_en_un_perfil_publico(texto: str, motivo: str):
    with pytest.raises(CommentNotAllowedError) as exc:
        verificar_comentario(texto)
    assert exc.value.motivo == motivo


async def _pagado(client: AsyncClient, clave: str) -> tuple[str, dict, dict]:
    turno, duenio, persona, _ = await _shift_at_status(
        client, f"{clave}_e@staffya.com", f"{clave}_w@staffya.com", "pagado"
    )
    return turno, duenio, persona


async def _calificar(client: AsyncClient, turno: str, quien: dict, **cuerpo):
    return await client.post(f"{API}/reviews/shifts/{turno}", headers=quien, json=cuerpo)


async def _cerrar_el_plazo(session_factory) -> None:
    """Una reseña se le muestra a quien la recibe cuando califica la otra
    parte o cuando cierra el plazo (`tests/test_resenas_publicacion.py`). Acá
    hay una sola: se publica como al cierre."""
    await run_review_publication(
        sessions=session_factory, now=datetime(2027, 1, 1, tzinfo=UTC)
    )


async def test_un_comentario_que_no_va_no_gasta_la_calificacion(
    client: AsyncClient, session_factory
):
    turno, duenio, persona = await _pagado(client, "mod_a")
    frenada = await _calificar(client, turno, duenio, rating=2, comment="Su cel: 1123456789")
    assert frenada.status_code == 422
    assert frenada.json()["detail"]["code"] == "resena_contacto"
    assert "teléfono" in frenada.json()["detail"]["message"]
    # Lo corrige y la envía: la reseña es una sola por turno.
    assert (await _calificar(client, turno, duenio, rating=2, comment="Llegó tarde")).status_code == 201
    await _cerrar_el_plazo(session_factory)
    [recibida] = (await client.get(f"{API}/reviews/received", headers=persona)).json()
    assert (recibida["rating"], recibida["comment"]) == (2, "Llegó tarde")


async def test_un_comentario_de_puros_espacios_es_no_comentar(client: AsyncClient):
    turno, duenio, _ = await _pagado(client, "mod_b")
    assert (await _calificar(client, turno, duenio, rating=5, comment="   ")).json()["comment"] is None


async def test_ocultar_deja_la_nota_y_saca_el_comentario_de_todos_lados(
    client: AsyncClient, session_factory
):
    turno, duenio, persona = await _pagado(client, "mod_c")
    creada = (await _calificar(client, turno, duenio, rating=1, comment="Texto feo")).json()
    await _cerrar_el_plazo(session_factory)
    admin = await make_admin(client, session_factory, ADMIN)
    de_la_persona = creada["reviewee_user_id"]
    perfil = (await client.get(f"{API}/workers/me/profile", headers=persona)).json()

    async def que_se_ve() -> dict:
        async def comentarios(ruta: str, quien: dict) -> list:
            filas = (await client.get(f"{API}{ruta}", headers=quien)).json()
            return [(f["rating"], f["comment"], f["comment_hidden"]) for f in filas]

        panel = (await client.get(f"{API}/shifts/me", headers=duenio)).json()
        return {
            "publica": await comentarios(f"/reviews/workers/{perfil['id']}", duenio),
            "recibida": await comentarios("/reviews/received", persona),
            "en el turno, quien la recibió": await comentarios(f"/reviews/shifts/{turno}", persona),
            "en el turno, quien la escribió": await comentarios(f"/reviews/shifts/{turno}", duenio),
            # Sin las fechas de publicación, que no tienen que ver con ocultar.
            "panel": {
                k: panel[0]["my_review"][k] for k in ("rating", "comment", "comment_hidden")
            },
            "nota": (await client.get(f"{API}/workers/me/profile", headers=persona)).json()["rating"],
        }

    a_la_vista = await que_se_ve()
    assert a_la_vista["publica"] == [(1, "Texto feo", False)]

    async def ver(oculto: bool, quien=admin) -> int:
        resp = await client.put(
            f"{API}/admin/reviews/{creada['id']}/comment-visibility",
            headers=quien,
            json={"hidden": oculto},
        )
        return resp.status_code

    assert await ver(True) == 204
    assert await ver(True) == 204  # Dos toques: no se anota dos veces.
    assert await que_se_ve() == {
        "publica": [(1, None, False)],
        "recibida": [(1, None, False)],
        "en el turno, quien la recibió": [(1, None, False)],
        # Quien la escribió sabe que se ocultó.
        "en el turno, quien la escribió": [(1, "Texto feo", True)],
        "panel": {"rating": 1, "comment": "Texto feo", "comment_hidden": True},
        "nota": a_la_vista["nota"],
    }
    [ficha] = (await client.get(f"{API}/admin/users/{de_la_persona}/reviews", headers=admin)).json()
    assert (ficha["comment"], ficha["comment_hidden"], ficha["written_by_them"]) == (
        "Texto feo",
        True,
        False,
    )
    # En los datos que se descargan: entero para quien lo escribió; a quien lo
    # recibió se le dice que está, sin el texto.
    [dejada] = (await client.get(EXPORT, headers=duenio)).json()["resenas_que_dejaste"]
    [recibida] = (await client.get(EXPORT, headers=persona)).json()["resenas_que_recibiste"]
    assert (dejada["comentario"], dejada["comentario_oculto_en_la_app"]) == ("Texto feo", True)
    assert (recibida["comentario"], recibida["comentario_oculto_en_la_app"]) == (None, True)
    assert recibida["puntaje"] == 1

    assert await ver(False) == 204
    assert await que_se_ve() == a_la_vista
    acciones = (await client.get(f"{API}/admin/actions", headers=admin)).json()
    de_resenas = [(a["action"], a["target_id"]) for a in acciones if "comentario" in a["action"]]
    autor = creada["reviewer_user_id"]
    assert de_resenas == [("mostrar_comentario", autor), ("ocultar_comentario", autor)]


async def test_moderar_es_solo_de_la_administracion(client: AsyncClient, session_factory):
    turno, duenio, persona = await _pagado(client, "mod_d")
    con = (await _calificar(client, turno, duenio, rating=4, comment="Bien")).json()
    sin = (await _calificar(client, turno, persona, rating=4)).json()
    admin = await make_admin(client, session_factory, ADMIN)
    ruta = f"{API}/admin/reviews/{{}}/comment-visibility"
    for quien in (duenio, persona):
        assert (
            await client.put(ruta.format(con["id"]), headers=quien, json={"hidden": True})
        ).status_code == 403
        assert (
            await client.get(f"{API}/admin/users/{con['reviewee_user_id']}/reviews", headers=quien)
        ).status_code == 403
    # Sin comentario no hay qué ocultar; y una que no existe, tampoco.
    for id_ in (sin["id"], con["shift_id"]):
        resp = await client.put(ruta.format(id_), headers=admin, json={"hidden": True})
        assert resp.status_code == 404

    async def ficha(id_, **pagina):
        return await client.get(f"{API}/admin/users/{id_}/reviews", headers=admin, params=pagina)

    # La que recibió y la que dejó, la más nueva primero, también de a páginas.
    async with session_factory() as session:
        await session.execute(
            update(ReviewModel)
            .where(ReviewModel.id == UUID(con["id"]))
            .values(created_at=datetime.now(UTC) - timedelta(days=1))
        )
        await session.commit()
    persona_id = con["reviewee_user_id"]
    assert [r["id"] for r in (await ficha(persona_id)).json()] == [sin["id"], con["id"]]
    assert [r["id"] for r in (await ficha(persona_id, limit=1, offset=1)).json()] == [con["id"]]
    assert (await ficha(uuid4())).status_code == 404
