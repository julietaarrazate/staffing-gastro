"""Locales validados (ADR-0063): un turno normal se hace en un local del
comercio que la administración revisó.

Antes de esto el comercio tenía una sola dirección que nadie miraba, y el
turno aceptaba la dirección que le mandaran: cualquier cuenta de comercio
podía citar a alguien en cualquier lugar.
"""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from httpx import AsyncClient

from app.core.config import settings
from app.modules.shift.domain.exceptions import ShiftPlaceNotAllowedError
from app.modules.shift.domain.lugar import LocalDelComercio, Lugar, resolver_lugar
from tests.conftest import auth_headers, confirm_email, make_admin, verificar_comercio

pytestmark = pytest.mark.asyncio

API = "/api/v1"
PALERMO = {
    "address": "Honduras 5000",
    "city": "Palermo",
    "latitude": -34.5875,
    "longitude": -58.4300,
}
CHACARITA = {
    "address": "Av. Corrientes 6500",
    "city": "Chacarita",
    "latitude": -34.5880,
    "longitude": -58.4540,
}
# A varias cuadras de los dos: no es ninguno de los locales.
OTRO_LADO = {
    "address": "Defensa 900",
    "city": "San Telmo",
    "latitude": -34.6180,
    "longitude": -58.3720,
}


@pytest.fixture
def regla_prendida(monkeypatch):
    monkeypatch.setattr(settings, "locales_validados_obligatorio", True)


async def _comercio(client: AsyncClient, session_factory, email: str, **perfil) -> dict:
    headers = await auth_headers(client, "employer", email)
    resp = await client.post(
        f"{API}/companies/me/profile",
        headers=headers,
        json={"name": "Bar Palermo", **(perfil or PALERMO)},
    )
    assert resp.status_code == 201, resp.text
    await confirm_email(session_factory, email)
    return headers


async def _locales(client: AsyncClient, headers: dict) -> list[dict]:
    resp = await client.get(f"{API}/companies/me/locations", headers=headers)
    assert resp.status_code == 200, resp.text
    return resp.json()


def _lugar(local: dict) -> dict:
    return {k: local[k] for k in ("address", "city", "latitude", "longitude")}


async def _validar(client: AsyncClient, admin: dict, local: dict) -> dict:
    resp = await client.post(
        f"{API}/admin/locations/{local['id']}/validate", headers=admin, json=_lugar(local)
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


def _turno(**overrides) -> dict:
    inicio = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0) + timedelta(days=2)
    payload = {
        "position": "mozo",
        "quantity": 1,
        "start_at": inicio.isoformat(),
        "end_at": (inicio + timedelta(hours=6)).isoformat(),
        "pay_amount": "70000.00",
    }
    payload.update(overrides)
    return payload


def _evento() -> dict:
    inicio = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0) + timedelta(days=3)
    return {
        "name": "Casamiento",
        "start_at": inicio.isoformat(),
        "end_at": (inicio + timedelta(hours=6)).isoformat(),
        "city": "San Telmo",
        "latitude": OTRO_LADO["latitude"],
        "longitude": OTRO_LADO["longitude"],
        "roles": [{"position": "mozo", "count": 2, "pay_amount": "70000.00"}],
    }


# --- La regla, sola ---


def _local(**overrides) -> LocalDelComercio:
    datos = {
        "id": uuid4(),
        "name": "Palermo",
        "address": "Honduras 5000",
        "city": "Palermo",
        "latitude": -34.5875,
        "longitude": -58.43,
        "validado": True,
    }
    datos.update(overrides)
    return LocalDelComercio(**datos)


def _pedido(location_id=None, **lugar) -> Lugar:
    base = {"address": None, "city": None, "latitude": None, "longitude": None}
    base.update(lugar)
    return Lugar(location_id=location_id, **base)


async def test_con_local_la_direccion_sale_del_local_y_no_del_pedido():
    local = _local()
    resuelto = resolver_lugar(
        [local], _pedido(local.id, address="Otra 123", city="Lejos"), obligatorio=True
    )
    assert (resuelto.location_id, resuelto.address, resuelto.city) == (
        local.id,
        "Honduras 5000",
        "Palermo",
    )
    assert (resuelto.latitude, resuelto.longitude) == (local.latitude, local.longitude)


async def test_un_local_ajeno_o_inexistente_es_el_mismo_error():
    with pytest.raises(ShiftPlaceNotAllowedError, match="no está entre los tuyos"):
        resolver_lugar([_local()], _pedido(uuid4()), obligatorio=False)


@pytest.mark.parametrize(
    ("rechazado", "dice"), [(False, "todavía está en revisión"), (True, "No pudimos validar")]
)
async def test_con_la_regla_el_local_tiene_que_estar_validado(rechazado, dice):
    local = _local(validado=False, rechazado=rechazado)
    with pytest.raises(ShiftPlaceNotAllowedError, match=dice):
        resolver_lugar([local], _pedido(local.id), obligatorio=True)
    # Apagada, el local se usa igual: lo que cambia es que la dirección sale de él.
    assert resolver_lugar([local], _pedido(local.id), obligatorio=False).location_id == local.id


async def test_una_app_de_antes_manda_la_direccion_y_se_reconoce_el_local():
    local = _local()
    por_direccion = resolver_lugar(
        [local], _pedido(address="  honduras 5000 ", city="PALERMO"), obligatorio=True
    )
    por_punto = resolver_lugar(
        [local], _pedido(city="Palermo", latitude=-34.5878, longitude=-58.4302), obligatorio=True
    )
    assert por_direccion.location_id == por_punto.location_id == local.id
    assert por_punto.address == "Honduras 5000"


@pytest.mark.parametrize(
    ("locales", "dice"),
    [
        ([], "primero cargá la dirección de tu local"),
        ([_local(validado=False)], "todavía está en revisión"),
        ([_local()], "uno de tus locales validados"),
    ],
)
async def test_una_direccion_suelta_se_rechaza_diciendo_que_hacer(locales, dice):
    with pytest.raises(ShiftPlaceNotAllowedError, match=dice):
        resolver_lugar(locales, _pedido(**OTRO_LADO), obligatorio=True)


async def test_un_local_en_revision_no_se_reconoce_por_la_direccion():
    """Sólo los validados: si no, alcanzaría con cargar un local para publicar ahí."""
    local = _local(validado=False)
    with pytest.raises(ShiftPlaceNotAllowedError):
        resolver_lugar([local], _pedido(**PALERMO), obligatorio=True)


async def test_apagada_una_direccion_suelta_queda_como_vino():
    pedido = _pedido(**OTRO_LADO)
    assert resolver_lugar([_local()], pedido, obligatorio=False) == pedido


# --- Los locales del comercio ---


async def test_la_direccion_del_perfil_es_el_local_principal_en_revision(
    client: AsyncClient, session_factory
):
    headers = await _comercio(client, session_factory, "local_principal@staffya.com")
    [local] = await _locales(client, headers)
    assert local["is_main"] is True
    assert local["status"] == "en_revision"
    assert _lugar(local) == PALERMO
    assert local["name"] == "Palermo"


async def test_un_perfil_sin_direccion_completa_no_tiene_local(
    client: AsyncClient, session_factory
):
    headers = await _comercio(
        client, session_factory, "sin_direccion@staffya.com", city="Palermo"
    )
    assert await _locales(client, headers) == []


async def test_cambiar_la_direccion_del_perfil_manda_el_local_a_revision(
    client: AsyncClient, session_factory
):
    headers = await _comercio(client, session_factory, "se_muda@staffya.com")
    admin = await make_admin(client, session_factory, "admin_muda@staffya.com")
    [local] = await _locales(client, headers)
    await _validar(client, admin, local)

    # Guardar el perfil con la misma dirección no toca la validación.
    igual = await client.put(
        f"{API}/companies/me/profile", headers=headers, json={"name": "Bar Nuevo", **PALERMO}
    )
    assert igual.status_code == 200, igual.text
    assert (await _locales(client, headers))[0]["status"] == "validado"

    mudado = await client.put(
        f"{API}/companies/me/profile", headers=headers, json={"name": "Bar Nuevo", **OTRO_LADO}
    )
    assert mudado.status_code == 200, mudado.text
    [local] = await _locales(client, headers)
    assert local["status"] == "en_revision"
    assert _lugar(local) == OTRO_LADO
    assert local["reviewed_at"] is None


async def test_sucursales_alta_edicion_y_borrado(client: AsyncClient, session_factory):
    headers = await _comercio(client, session_factory, "sucursales@staffya.com")
    admin = await make_admin(client, session_factory, "admin_sucursales@staffya.com")

    alta = await client.post(
        f"{API}/companies/me/locations", headers=headers, json={"name": "Chacarita", **CHACARITA}
    )
    assert alta.status_code == 201, alta.text
    sucursal = alta.json()
    assert (sucursal["is_main"], sucursal["status"]) == (False, "en_revision")

    repetida = await client.post(
        f"{API}/companies/me/locations", headers=headers, json={"name": "Otra vez", **CHACARITA}
    )
    assert repetida.status_code == 422
    assert "Ya tenés cargado ese lugar" in repetida.json()["detail"]

    await _validar(client, admin, sucursal)
    # Cambiarle el nombre no la manda a revisión; cambiarle el lugar, sí.
    renombrada = await client.put(
        f"{API}/companies/me/locations/{sucursal['id']}",
        headers=headers,
        json={"name": "Chaca", **CHACARITA},
    )
    assert renombrada.status_code == 200, renombrada.text
    assert (renombrada.json()["name"], renombrada.json()["status"]) == ("Chaca", "validado")
    mudada = await client.put(
        f"{API}/companies/me/locations/{sucursal['id']}",
        headers=headers,
        json={"name": "Chaca", **OTRO_LADO},
    )
    assert mudada.json()["status"] == "en_revision"

    principal = (await _locales(client, headers))[0]
    assert principal["is_main"] is True
    no_se_borra = await client.delete(
        f"{API}/companies/me/locations/{principal['id']}", headers=headers
    )
    assert no_se_borra.status_code == 422
    borrada = await client.delete(
        f"{API}/companies/me/locations/{sucursal['id']}", headers=headers
    )
    assert borrada.status_code == 204
    assert [x["id"] for x in await _locales(client, headers)] == [principal["id"]]


async def test_el_primer_local_cargado_es_el_principal_y_pasa_al_perfil(
    client: AsyncClient, session_factory
):
    headers = await _comercio(client, session_factory, "primero@staffya.com", city="Palermo")
    alta = await client.post(
        f"{API}/companies/me/locations", headers=headers, json={"name": "Central", **CHACARITA}
    )
    assert alta.status_code == 201, alta.text
    assert alta.json()["is_main"] is True
    perfil = (await client.get(f"{API}/companies/me/profile", headers=headers)).json()
    assert _lugar(perfil) == CHACARITA


async def test_el_local_de_otro_comercio_no_existe(client: AsyncClient, session_factory):
    duenio = await _comercio(client, session_factory, "duenio_local@staffya.com")
    otro = await _comercio(client, session_factory, "otro_local@staffya.com", **CHACARITA)
    [ajeno] = await _locales(client, duenio)

    editar = await client.put(
        f"{API}/companies/me/locations/{ajeno['id']}",
        headers=otro,
        json={"name": "Mío", **OTRO_LADO},
    )
    borrar = await client.delete(f"{API}/companies/me/locations/{ajeno['id']}", headers=otro)
    inexistente = await client.delete(f"{API}/companies/me/locations/{uuid4()}", headers=otro)
    assert editar.status_code == borrar.status_code == inexistente.status_code == 404
    assert editar.json() == borrar.json() == inexistente.json()
    assert _lugar((await _locales(client, duenio))[0]) == PALERMO


# --- Administración ---


async def test_la_cola_muestra_de_quien_es_y_si_el_negocio_esta_verificado(
    client: AsyncClient, session_factory
):
    await _comercio(client, session_factory, "verificado_cola@staffya.com")
    await _comercio(client, session_factory, "sin_verificar_cola@staffya.com", **CHACARITA)
    await verificar_comercio(session_factory, "verificado_cola@staffya.com")
    admin = await make_admin(client, session_factory, "admin_cola@staffya.com")

    resp = await client.get(f"{API}/admin/locations/pending", headers=admin)
    assert resp.status_code == 200, resp.text
    cola = resp.json()
    assert cola["total"] == 2
    por_barrio = {item["city"]: item for item in cola["items"]}
    assert por_barrio["Palermo"]["business_verified"] is True
    assert por_barrio["Chacarita"]["business_verified"] is False
    assert por_barrio["Palermo"]["company_name"] == "Bar Palermo"


async def test_solo_la_administracion_ve_la_cola_y_decide(client: AsyncClient, session_factory):
    headers = await _comercio(client, session_factory, "no_admin@staffya.com")
    [local] = await _locales(client, headers)
    cola = await client.get(f"{API}/admin/locations/pending", headers=headers)
    validar = await client.post(
        f"{API}/admin/locations/{local['id']}/validate", headers=headers, json=_lugar(local)
    )
    assert cola.status_code == validar.status_code == 403
    assert (await _locales(client, headers))[0]["status"] == "en_revision"


async def test_validar_avisa_al_comercio_y_saca_el_local_de_la_cola(
    client: AsyncClient, session_factory
):
    headers = await _comercio(client, session_factory, "se_valida@staffya.com")
    admin = await make_admin(client, session_factory, "admin_valida@staffya.com")
    [local] = await _locales(client, headers)

    validado = await _validar(client, admin, local)
    assert validado["status"] == "validado"
    [local] = await _locales(client, headers)
    assert local["status"] == "validado" and local["reviewed_at"] is not None
    assert (await client.get(f"{API}/admin/locations/pending", headers=admin)).json()["total"] == 0
    avisos = (await client.get(f"{API}/notifications", headers=headers)).json()
    assert any("quedó validado" in aviso["message"] for aviso in avisos)

    # Decidir dos veces no: ya no está en revisión.
    otra_vez = await client.post(
        f"{API}/admin/locations/{local['id']}/validate", headers=admin, json=_lugar(local)
    )
    assert otra_vez.status_code == 409


async def test_rechazar_guarda_el_motivo_y_corregir_lo_vuelve_a_la_cola(
    client: AsyncClient, session_factory
):
    headers = await _comercio(client, session_factory, "se_rechaza@staffya.com")
    admin = await make_admin(client, session_factory, "admin_rechaza@staffya.com")
    [local] = await _locales(client, headers)

    sin_motivo = await client.post(
        f"{API}/admin/locations/{local['id']}/reject", headers=admin, json=_lugar(local)
    )
    assert sin_motivo.status_code == 422
    rechazado = await client.post(
        f"{API}/admin/locations/{local['id']}/reject",
        headers=admin,
        json={**_lugar(local), "reason": "En esa dirección hay una casa."},
    )
    assert rechazado.status_code == 200, rechazado.text
    [local] = await _locales(client, headers)
    assert local["status"] == "rechazado"
    assert local["rejection_reason"] == "En esa dirección hay una casa."
    avisos = (await client.get(f"{API}/notifications", headers=headers)).json()
    assert any("En esa dirección hay una casa." in aviso["message"] for aviso in avisos)

    # Reenviarlo, aunque sea igual, lo vuelve a poner en la cola.
    corregido = await client.put(
        f"{API}/companies/me/locations/{local['id']}",
        headers=headers,
        json={"name": local["name"], **_lugar(local)},
    )
    assert corregido.json()["status"] == "en_revision"
    assert corregido.json()["rejection_reason"] is None


async def test_si_el_comercio_cambio_el_lugar_mientras_se_revisaba_no_se_decide(
    client: AsyncClient, session_factory
):
    """Quien revisa valida lo que vio. Sin esto, el comercio podía cambiar la
    dirección justo antes del «validar» y quedaba validada una que nadie miró."""
    headers = await _comercio(client, session_factory, "carrera@staffya.com")
    admin = await make_admin(client, session_factory, "admin_carrera@staffya.com")
    [visto] = await _locales(client, headers)
    await client.put(
        f"{API}/companies/me/locations/{visto['id']}",
        headers=headers,
        json={"name": visto["name"], **OTRO_LADO},
    )

    validar = await client.post(
        f"{API}/admin/locations/{visto['id']}/validate", headers=admin, json=_lugar(visto)
    )
    rechazar = await client.post(
        f"{API}/admin/locations/{visto['id']}/reject",
        headers=admin,
        json={**_lugar(visto), "reason": "No existe."},
    )
    assert validar.status_code == rechazar.status_code == 409
    assert "cambió el lugar" in validar.json()["detail"]
    assert (await _locales(client, headers))[0]["status"] == "en_revision"


# --- El turno ---


async def _comercio_validado(client: AsyncClient, session_factory, email: str) -> tuple:
    headers = await _comercio(client, session_factory, email)
    admin = await make_admin(client, session_factory, f"admin_{email}")
    [local] = await _locales(client, headers)
    await _validar(client, admin, local)
    return headers, admin, local


async def test_el_turno_toma_la_direccion_del_local_y_no_la_del_pedido(
    client: AsyncClient, session_factory, regla_prendida
):
    headers, _admin, local = await _comercio_validado(client, session_factory, "toma@staffya.com")
    resp = await client.post(
        f"{API}/shifts", headers=headers, json=_turno(location_id=local["id"], **OTRO_LADO)
    )
    assert resp.status_code == 201, resp.text
    turno = resp.json()
    assert turno["location_id"] == local["id"]
    assert _lugar(turno) == PALERMO


async def test_con_la_regla_no_se_crea_un_turno_en_cualquier_direccion(
    client: AsyncClient, session_factory, regla_prendida
):
    headers, _admin, _local = await _comercio_validado(
        client, session_factory, "cualquier@staffya.com"
    )
    resp = await client.post(f"{API}/shifts", headers=headers, json=_turno(**OTRO_LADO))
    assert resp.status_code == 400
    assert "uno de tus locales validados" in resp.json()["detail"]


async def test_con_la_regla_un_local_en_revision_no_alcanza(
    client: AsyncClient, session_factory, regla_prendida
):
    headers = await _comercio(client, session_factory, "en_revision@staffya.com")
    [local] = await _locales(client, headers)
    con_local = await client.post(
        f"{API}/shifts", headers=headers, json=_turno(location_id=local["id"])
    )
    con_direccion = await client.post(f"{API}/shifts", headers=headers, json=_turno(**PALERMO))
    assert con_local.status_code == con_direccion.status_code == 400
    assert "todavía está en revisión" in con_local.json()["detail"]
    assert "todavía está en revisión" in con_direccion.json()["detail"]


async def test_no_se_publica_en_el_local_de_otro_comercio(
    client: AsyncClient, session_factory, regla_prendida
):
    _duenio, _admin, ajeno = await _comercio_validado(
        client, session_factory, "duenio_turno@staffya.com"
    )
    otro = await _comercio(client, session_factory, "otro_turno@staffya.com", **CHACARITA)
    con_ajeno = await client.post(
        f"{API}/shifts", headers=otro, json=_turno(location_id=ajeno["id"])
    )
    inexistente = await client.post(
        f"{API}/shifts", headers=otro, json=_turno(location_id=str(uuid4()))
    )
    assert con_ajeno.status_code == inexistente.status_code == 400
    assert con_ajeno.json() == inexistente.json()


async def test_una_app_de_antes_sigue_publicando_en_su_local(
    client: AsyncClient, session_factory, regla_prendida
):
    """Manda la dirección y no el local: se reconoce y queda anotado."""
    headers, _admin, local = await _comercio_validado(
        client, session_factory, "app_vieja@staffya.com"
    )
    creado = await client.post(f"{API}/shifts", headers=headers, json=_turno(**PALERMO))
    assert creado.status_code == 201, creado.text
    assert creado.json()["location_id"] == local["id"]
    publicado = await client.post(f"{API}/shifts/{creado.json()['id']}/publish", headers=headers)
    assert publicado.status_code == 200, publicado.text


async def test_un_borrador_de_antes_no_se_publica_en_cualquier_direccion(
    client: AsyncClient, session_factory, monkeypatch
):
    headers, _admin, _local = await _comercio_validado(
        client, session_factory, "borrador_viejo@staffya.com"
    )
    borrador = await client.post(f"{API}/shifts", headers=headers, json=_turno(**OTRO_LADO))
    assert borrador.status_code == 201, borrador.text

    monkeypatch.setattr(settings, "locales_validados_obligatorio", True)
    publicar = await client.post(f"{API}/shifts/{borrador.json()['id']}/publish", headers=headers)
    assert publicar.status_code == 400
    assert "uno de tus locales validados" in publicar.json()["detail"]


async def test_si_el_local_se_muda_el_borrador_no_sale_hasta_que_se_valide_de_nuevo(
    client: AsyncClient, session_factory, regla_prendida
):
    headers, admin, local = await _comercio_validado(client, session_factory, "muda@staffya.com")
    borrador = (
        await client.post(f"{API}/shifts", headers=headers, json=_turno(location_id=local["id"]))
    ).json()
    mudado = (
        await client.put(
            f"{API}/companies/me/locations/{local['id']}",
            headers=headers,
            json={"name": local["name"], **OTRO_LADO},
        )
    ).json()

    publicar = await client.post(f"{API}/shifts/{borrador['id']}/publish", headers=headers)
    assert publicar.status_code == 400
    assert "todavía está en revisión" in publicar.json()["detail"]

    await _validar(client, admin, mudado)
    publicar = await client.post(f"{API}/shifts/{borrador['id']}/publish", headers=headers)
    assert publicar.status_code == 200, publicar.text
    # Sale con la dirección que se validó, no con la del borrador.
    assert _lugar(publicar.json()) == OTRO_LADO


async def test_un_turno_publicado_se_puede_corregir_aunque_su_local_vuelva_a_revision(
    client: AsyncClient, session_factory, regla_prendida
):
    """Lo ya publicado no cambia ni se traba: corregir el horario no vuelve a
    discutir el lugar."""
    headers, _admin, local = await _comercio_validado(
        client, session_factory, "publicado@staffya.com"
    )
    turno = (
        await client.post(f"{API}/shifts", headers=headers, json=_turno(location_id=local["id"]))
    ).json()
    assert (
        await client.post(f"{API}/shifts/{turno['id']}/publish", headers=headers)
    ).status_code == 200
    await client.put(
        f"{API}/companies/me/locations/{local['id']}",
        headers=headers,
        json={"name": local["name"], **OTRO_LADO},
    )

    nuevo = _turno(location_id=local["id"], pay_amount="80000.00")
    con_local = await client.put(f"{API}/shifts/{turno['id']}", headers=headers, json=nuevo)
    assert con_local.status_code == 200, con_local.text
    # Y como lo manda una app de antes: la misma dirección, sin el local.
    como_antes = await client.put(
        f"{API}/shifts/{turno['id']}",
        headers=headers,
        json=_turno(pay_amount="90000.00", **PALERMO),
    )
    assert como_antes.status_code == 200, como_antes.text
    assert _lugar(como_antes.json()) == PALERMO
    assert como_antes.json()["location_id"] == local["id"]


async def test_con_la_regla_no_se_le_cambia_el_lugar_a_un_turno_por_una_direccion_suelta(
    client: AsyncClient, session_factory, regla_prendida
):
    headers, _admin, local = await _comercio_validado(
        client, session_factory, "cambia_lugar@staffya.com"
    )
    turno = (
        await client.post(f"{API}/shifts", headers=headers, json=_turno(location_id=local["id"]))
    ).json()
    resp = await client.put(
        f"{API}/shifts/{turno['id']}", headers=headers, json=_turno(**OTRO_LADO)
    )
    assert resp.status_code == 400
    assert "uno de tus locales validados" in resp.json()["detail"]


async def test_con_la_regla_un_evento_lo_pide_un_comercio_con_un_local_validado(
    client: AsyncClient, session_factory, regla_prendida
):
    sin_validar = await _comercio(client, session_factory, "evento_sin@staffya.com")
    resp = await client.post(f"{API}/shifts/events", headers=sin_validar, json=_evento())
    assert resp.status_code == 400
    assert "todavía está en revisión" in resp.json()["detail"]

    validado, _admin, _local = await _comercio_validado(
        client, session_factory, "evento_con@staffya.com"
    )
    resp = await client.post(f"{API}/shifts/events", headers=validado, json=_evento())
    assert resp.status_code == 201, resp.text
    # El evento puede ser en otro lugar: no lleva local.
    puestos = (await client.get(f"{API}/shifts/me", headers=validado)).json()
    assert {p["city"] for p in puestos} == {"San Telmo"}
    assert {p["location_id"] for p in puestos} == {None}


async def test_apagada_todo_sigue_como_antes_y_el_local_se_guarda_si_viene(
    client: AsyncClient, session_factory
):
    """Entra apagada: nada de lo que hoy anda se rechaza."""
    assert settings.locales_validados_obligatorio is False
    headers = await _comercio(client, session_factory, "apagada@staffya.com")
    [local] = await _locales(client, headers)  # en revisión

    suelto = await client.post(f"{API}/shifts", headers=headers, json=_turno(**OTRO_LADO))
    assert suelto.status_code == 201, suelto.text
    assert suelto.json()["location_id"] is None
    assert _lugar(suelto.json()) == OTRO_LADO
    assert (
        await client.post(f"{API}/shifts/{suelto.json()['id']}/publish", headers=headers)
    ).status_code == 200

    con_local = await client.post(
        f"{API}/shifts", headers=headers, json=_turno(location_id=local["id"], **OTRO_LADO)
    )
    assert con_local.status_code == 201, con_local.text
    assert con_local.json()["location_id"] == local["id"]
    assert _lugar(con_local.json()) == PALERMO

    evento = await client.post(f"{API}/shifts/events", headers=headers, json=_evento())
    assert evento.status_code == 201, evento.text
