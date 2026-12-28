"""Quién puede buscar personas y con qué nombre las ve (auditoría antes de la
beta, W1 / decisión C20).

Antes alcanzaba con registrarse como comercio: sin perfil del local, sin mail
confirmado y sin tope, cualquier cuenta listaba a todas las personas con
nombre y apellido, foto y zona, y abría sus fichas. Desde este cambio:

- buscar pide el mail confirmado y el perfil del local, y tiene tope por
  cuenta;
- la ficha de alguien con quien no hubo trato pide lo mismo, y también tiene
  tope;
- el nombre completo se ve cuando hubo trato: la persona se postuló, el
  comercio la invitó o la tiene asignada. Si no, el nombre de pila. Vale
  para «Buscar personas», la ficha, «Recomendados» y los favoritos.
"""

from datetime import timedelta
from uuid import uuid4

import pytest
from httpx import AsyncClient

from app.core.config import settings
from app.core.rate_limit import reset_all_rate_limiters
from app.main import app
from app.modules.identity.api.dependencies import EMAIL_NOT_CONFIRMED_CODE
from app.modules.matching.api.routes import SEARCH_NEEDS_COMPANY_DETAIL
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from app.modules.worker.domain.nombre_visible import nombre_de_pila, nombre_visible
from tests._plazos import API, EN_EL_LOCAL, accion, comercio, elegir, persona, postular, publicado
from tests.conftest import auth_headers, confirm_email, make_admin

pytestmark = pytest.mark.asyncio

EN_DOS_DIAS = timedelta(days=2)
ANA = "Ana María Mozo"


@pytest.fixture
def mails():
    """Con un proveedor de mails que anda, el mail de confirmación sale y la
    cuenta queda con el email por confirmar (`email_confirmation_required`)."""
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_email_sender, None)


@pytest.fixture
def con_topes(monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    reset_all_rate_limiters()
    yield
    reset_all_rate_limiters()


async def _buscar(client: AsyncClient, quien: dict, **params):
    return await client.get(
        f"{API}/matching/search", headers=quien, params={**EN_EL_LOCAL, **params}
    )


async def _nombres(client: AsyncClient, quien: dict) -> list[str]:
    resp = await _buscar(client, quien)
    assert resp.status_code == 200, resp.text
    return [w["full_name"] for w in resp.json()]


async def _ficha(client: AsyncClient, quien: dict, perfil: str):
    return await client.get(f"{API}/workers/{perfil}", headers=quien)


async def _invitar(client: AsyncClient, duenio: dict, turno: str, perfil: str):
    return await client.post(
        f"{API}/shifts/{turno}/invitations", headers=duenio, json={"worker_profile_id": perfil}
    )


# --- El nombre de pila ------------------------------------------------------


@pytest.mark.parametrize(
    ("completo", "de_pila"),
    [
        ("Ana María Mozo", "Ana"),
        ("  Juan   Pérez ", "Juan"),
        ("Cher", "Cher"),
        ("", ""),
        (None, ""),
    ],
)
async def test_el_nombre_de_pila_es_la_primera_palabra(completo, de_pila):
    assert nombre_de_pila(completo) == de_pila
    assert nombre_visible(completo, hay_trato=False) == de_pila
    assert nombre_visible(completo, hay_trato=True) == (completo or "")


# --- Quién puede buscar -----------------------------------------------------


async def test_sin_el_perfil_del_local_no_se_busca(client):
    await persona(client, "ana@test.com", ANA)
    sin_local = await auth_headers(client, "employer", "nuevo@test.com", "Dani Bar")

    resp = await _buscar(client, sin_local)

    assert resp.status_code == 400
    assert resp.json()["detail"] == SEARCH_NEEDS_COMPANY_DETAIL
    # Con el perfil del local creado, busca.
    creado = await client.post(
        f"{API}/companies/me/profile",
        headers=sin_local,
        json={"name": "Bar Nuevo", "city": "Palermo", **EN_EL_LOCAL},
    )
    assert creado.status_code in (200, 201), creado.text
    assert (await _buscar(client, sin_local)).status_code == 200


async def test_sin_confirmar_el_mail_no_se_busca(client, session_factory, mails):
    await persona(client, "ana@test.com", ANA)
    await confirm_email(session_factory, "ana@test.com")
    duenio = await comercio(client, "bar@test.com")

    resp = await _buscar(client, duenio)

    assert resp.status_code == 403
    assert resp.json()["detail"]["code"] == EMAIL_NOT_CONFIRMED_CODE
    await confirm_email(session_factory, "bar@test.com")
    assert await _nombres(client, duenio) == ["Ana"]


async def test_a_quien_el_mail_nunca_le_pudo_salir_no_se_la_frena(client):
    """Sin proveedor de mails la confirmación no sale: como en publicar, nadie
    queda trabado por un problema nuestro."""
    await persona(client, "ana@test.com", ANA)
    duenio = await comercio(client, "bar@test.com")
    assert await _nombres(client, duenio) == ["Ana"]


async def test_quien_trabaja_no_busca_personas(client):
    quien, _ = await persona(client, "ana@test.com", ANA)
    assert (await _buscar(client, quien)).status_code == 403


async def test_la_busqueda_no_acepta_mas_de_lo_que_pide_la_pantalla(client):
    duenio = await comercio(client, "bar@test.com")
    assert (await _buscar(client, duenio, limit=50, radius_km=100)).status_code == 200
    assert (await _buscar(client, duenio, limit=51)).status_code == 422
    assert (await _buscar(client, duenio, radius_km=101)).status_code == 422


# --- Con qué nombre se ve a cada persona ------------------------------------


async def test_quien_busca_ve_el_nombre_de_pila(client):
    await persona(client, "ana@test.com", ANA)
    await persona(client, "juan@test.com", "Juan Pérez")
    duenio = await comercio(client, "bar@test.com")

    assert sorted(await _nombres(client, duenio)) == ["Ana", "Juan"]


async def test_el_nombre_completo_aparece_cuando_la_persona_se_postula(client):
    quien, perfil = await persona(client, "ana@test.com", ANA)
    await persona(client, "juan@test.com", "Juan Pérez")
    duenio = await comercio(client, "bar@test.com")
    otro = await comercio(client, "otro@test.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)
    assert (await postular(client, turno, quien)).status_code in (200, 201)

    # Sólo de quien se postuló, y sólo para ese comercio.
    assert sorted(await _nombres(client, duenio)) == [ANA, "Juan"]
    assert sorted(await _nombres(client, otro)) == ["Ana", "Juan"]
    assert (await _ficha(client, duenio, perfil)).json()["full_name"] == ANA
    assert (await _ficha(client, otro, perfil)).json()["full_name"] == "Ana"


async def test_el_nombre_completo_aparece_cuando_el_comercio_la_invita(client):
    _, perfil = await persona(client, "ana@test.com", ANA)
    duenio = await comercio(client, "bar@test.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)
    assert await _nombres(client, duenio) == ["Ana"]

    invitada = await _invitar(client, duenio, turno, perfil)

    assert invitada.status_code in (200, 201), invitada.text
    assert await _nombres(client, duenio) == [ANA]
    assert (await _ficha(client, duenio, perfil)).json()["full_name"] == ANA


async def test_el_nombre_completo_aparece_cuando_la_tiene_asignada(client):
    quien, perfil = await persona(client, "ana@test.com", ANA)
    duenio = await comercio(client, "bar@test.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)

    assert (await elegir(client, turno, duenio, perfil)).status_code == 200

    assert await _nombres(client, duenio) == [ANA]
    # Y sigue después de que la persona deja el turno: ya hubo trato.
    assert (await accion(client, turno, "reject", quien)).status_code == 200
    assert (await _ficha(client, duenio, perfil)).json()["full_name"] == ANA


async def test_la_admin_ve_el_nombre_completo(client, session_factory):
    _, perfil = await persona(client, "ana@test.com", ANA)
    admin = await make_admin(client, session_factory, "admin@test.com")

    assert await _nombres(client, admin) == [ANA]
    assert (await _ficha(client, admin, perfil)).json()["full_name"] == ANA


# --- La ficha ---------------------------------------------------------------


async def test_la_ficha_sin_trato_muestra_el_nombre_de_pila(client):
    quien, perfil = await persona(client, "ana@test.com", ANA)
    otra, _ = await persona(client, "juana@test.com", "Juana Cocinera")
    duenio = await comercio(client, "bar@test.com")

    assert (await _ficha(client, duenio, perfil)).json()["full_name"] == "Ana"
    # Otra persona que trabaja tampoco ve el apellido.
    assert (await _ficha(client, otra, perfil)).json()["full_name"] == "Ana"
    # La dueña de la ficha se ve entera.
    assert (await _ficha(client, quien, perfil)).json()["full_name"] == ANA


async def test_la_ficha_de_alguien_sin_trato_pide_lo_mismo_que_buscar(
    client, session_factory, mails
):
    _, perfil = await persona(client, "ana@test.com", ANA)
    sin_local = await auth_headers(client, "employer", "nuevo@test.com", "Dani Bar")
    await confirm_email(session_factory, "nuevo@test.com")
    sin_confirmar = await comercio(client, "bar@test.com")
    no_existe = str(uuid4())

    # Sin el perfil del local: como si la ficha no existiera.
    assert (await _ficha(client, sin_local, perfil)).status_code == 404
    # Sin confirmar el mail: el aviso de siempre, con «Reenviar mail».
    frenada = await _ficha(client, sin_confirmar, perfil)
    assert frenada.status_code == 403
    assert frenada.json()["detail"]["code"] == EMAIL_NOT_CONFIRMED_CODE
    # La respuesta es la misma para un id que no existe: no dice cuál hay.
    assert (await _ficha(client, sin_local, no_existe)).status_code == 404
    assert (await _ficha(client, sin_confirmar, no_existe)).status_code == 403

    await confirm_email(session_factory, "bar@test.com")
    assert (await _ficha(client, sin_confirmar, perfil)).json()["full_name"] == "Ana"
    assert (await _ficha(client, sin_confirmar, no_existe)).status_code == 404


async def test_con_trato_la_ficha_abre_aunque_falte_confirmar_el_mail(
    client, session_factory, mails
):
    """Un comercio que ya tiene a alguien postulado (cuentas de antes de que
    publicar pidiera el mail confirmado) le sigue viendo la ficha."""
    quien, perfil = await persona(client, "ana@test.com", ANA)
    await confirm_email(session_factory, "ana@test.com")
    duenio = await comercio(client, "bar@test.com")
    await confirm_email(session_factory, "bar@test.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)
    assert (await postular(client, turno, quien)).status_code in (200, 201)
    from sqlalchemy import update

    from app.modules.identity.infrastructure.models import UserModel

    async with session_factory() as session:
        await session.execute(
            update(UserModel).where(UserModel.email == "bar@test.com").values(is_verified=False)
        )
        await session.commit()

    resp = await _ficha(client, duenio, perfil)

    assert resp.status_code == 200, resp.text
    assert resp.json()["full_name"] == ANA


# --- «Recomendados» y favoritos ---------------------------------------------


async def test_las_recomendadas_para_un_turno_van_con_el_nombre_de_pila(client):
    quien, _ = await persona(client, "ana@test.com", ANA)
    await persona(client, "juan@test.com", "Juan Pérez")
    duenio = await comercio(client, "bar@test.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)

    antes = await client.get(f"{API}/shifts/{turno}/candidates", headers=duenio)
    assert antes.status_code == 200, antes.text
    assert sorted(c["full_name"] for c in antes.json()) == ["Ana", "Juan"]

    assert (await postular(client, turno, quien)).status_code in (200, 201)
    despues = await client.get(f"{API}/shifts/{turno}/candidates", headers=duenio)
    assert sorted(c["full_name"] for c in despues.json()) == [ANA, "Juan"]


async def test_los_favoritos_van_con_el_nombre_de_pila_hasta_que_hay_trato(client):
    quien, perfil = await persona(client, "ana@test.com", ANA)
    duenio = await comercio(client, "bar@test.com")
    marcada = await client.put(f"{API}/favorites/{perfil}", headers=duenio)
    assert marcada.status_code == 200, marcada.text

    antes = await client.get(f"{API}/favorites", headers=duenio)
    assert [f["full_name"] for f in antes.json()] == ["Ana"]

    turno = await publicado(client, duenio, en=EN_DOS_DIAS)
    assert (await postular(client, turno, quien)).status_code in (200, 201)
    despues = await client.get(f"{API}/favorites", headers=duenio)
    assert [f["full_name"] for f in despues.json()] == [ANA]


# --- Los topes --------------------------------------------------------------


async def test_las_busquedas_tienen_tope_por_cuenta(client, con_topes):
    duenio = await comercio(client, "bar@test.com")
    otro = await comercio(client, "otro@test.com")

    for _ in range(30):
        assert (await _buscar(client, duenio)).status_code == 200
    pasada = await _buscar(client, duenio)

    assert pasada.status_code == 429
    assert "Retry-After" in pasada.headers
    # El tope es de la cuenta: otro comercio busca sin problema.
    assert (await _buscar(client, otro)).status_code == 200


async def test_las_fichas_sin_trato_tienen_tope_y_las_de_quien_se_postulo_no_cuentan(
    client, con_topes
):
    quien, perfil = await persona(client, "ana@test.com", ANA)
    _, sin_trato = await persona(client, "juan@test.com", "Juan Pérez")
    duenio = await comercio(client, "bar@test.com")
    turno = await publicado(client, duenio, en=EN_DOS_DIAS)
    assert (await postular(client, turno, quien)).status_code in (200, 201)

    # Las de quien se postuló no gastan el tope.
    for _ in range(70):
        assert (await _ficha(client, duenio, perfil)).status_code == 200
    for _ in range(60):
        assert (await _ficha(client, duenio, sin_trato)).status_code == 200

    assert (await _ficha(client, duenio, sin_trato)).status_code == 429
    # Con el tope gastado, la ficha de quien se postuló sigue abriendo.
    assert (await _ficha(client, duenio, perfil)).status_code == 200
    # La propia tampoco cuenta.
    for _ in range(70):
        assert (await _ficha(client, quien, perfil)).status_code == 200
