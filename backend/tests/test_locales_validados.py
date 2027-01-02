"""Locales validados (ADR-0063): un turno normal se hace en un local del
comercio que la administración revisó.

Antes de esto el comercio tenía una sola dirección que nadie miraba, y el
turno aceptaba la dirección que le mandaran: cualquier cuenta de comercio
podía citar a alguien en cualquier lugar.
"""

from datetime import UTC, datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import event, update
from sqlalchemy.util import await_only

from app.core.config import settings
from app.modules.company.application import locations as locations_app
from app.modules.company.application.locations import sincronizar_local_principal
from app.modules.company.domain.locations import (
    CompanyLocation,
    CompanyLocationChangedError,
    LocationStatus,
)
from app.modules.company.infrastructure.location_repository import (
    SqlAlchemyCompanyLocationRepository,
)
from app.modules.company.infrastructure.models import CompanyLocationModel
from app.modules.company.infrastructure.repositories import SqlAlchemyCompanyProfileRepository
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


async def _comercio(
    client: AsyncClient, session_factory, email: str, *, verificado: bool = True, **perfil
) -> dict:
    headers = await auth_headers(client, "employer", email)
    resp = await client.post(
        f"{API}/companies/me/profile",
        headers=headers,
        json={"name": "Bar Palermo", **(perfil or PALERMO)},
    )
    assert resp.status_code == 201, resp.text
    await confirm_email(session_factory, email)
    # Sin el negocio verificado no se le puede validar ningún local.
    if verificado:
        await verificar_comercio(session_factory, email)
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
    headers = await _comercio(client, session_factory, "sin_direccion@staffya.com", city="Palermo")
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
    borrada = await client.delete(f"{API}/companies/me/locations/{sucursal['id']}", headers=headers)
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


async def test_no_se_valida_el_local_de_un_negocio_sin_verificar(
    client: AsyncClient, session_factory
):
    headers = await _comercio(
        client, session_factory, "sin_constancia@staffya.com", verificado=False
    )
    admin = await make_admin(client, session_factory, "admin_constancia@staffya.com")
    [local] = await _locales(client, headers)
    url = f"{API}/admin/locations/{local['id']}/validate"

    resp = await client.post(url, headers=admin, json=_lugar(local))
    assert resp.status_code == 409, resp.text
    assert resp.json()["detail"] == (
        "Este negocio todavía no está verificado. Falta su constancia."
    )
    assert (await _locales(client, headers))[0]["status"] == "en_revision"

    # Con la constancia aprobada, el mismo local pasa solo a «listo».
    await verificar_comercio(session_factory, "sin_constancia@staffya.com")
    cola = (await client.get(f"{API}/admin/locations/pending", headers=admin)).json()
    assert (cola["total"], cola["waiting_verification"]) == (1, 0)
    assert (await _validar(client, admin, local))["business_verified"] is True


async def test_rechazar_se_puede_aunque_el_negocio_no_este_verificado(
    client: AsyncClient, session_factory
):
    headers = await _comercio(
        client, session_factory, "rechazo_sin@staffya.com", verificado=False
    )
    admin = await make_admin(client, session_factory, "admin_rechazo_sin@staffya.com")
    [local] = await _locales(client, headers)
    resp = await client.post(
        f"{API}/admin/locations/{local['id']}/reject",
        headers=admin,
        json={**_lugar(local), "reason": "La dirección está incompleta"},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "rechazado"
    assert resp.json()["business_verified"] is False


async def test_la_cola_pone_primero_los_listos_y_cuenta_solo_esos(
    client: AsyncClient, session_factory, monkeypatch
):
    # El que espera la constancia llegó antes: igual va al final.
    await _comercio(client, session_factory, "esperando_1@staffya.com", verificado=False)
    await _comercio(client, session_factory, "listo_1@staffya.com", **CHACARITA)
    await _comercio(
        client, session_factory, "esperando_2@staffya.com", verificado=False, **OTRO_LADO
    )
    admin = await make_admin(client, session_factory, "admin_orden@staffya.com")
    # La cola ordena por `updated_at` y SQLite lo guarda en segundos enteros:
    # se fijan, para que el orden esperado no dependa del azar.
    async with session_factory() as session:
        for minuto, barrio in enumerate(("Palermo", "Chacarita", "San Telmo")):
            await session.execute(
                update(CompanyLocationModel)
                .where(CompanyLocationModel.city == barrio)
                .values(updated_at=datetime(2026, 12, 30, 12, minuto, tzinfo=UTC))
            )
        await session.commit()

    cola = (await client.get(f"{API}/admin/locations/pending", headers=admin)).json()
    assert [(i["city"], i["business_verified"]) for i in cola["items"]] == [
        ("Chacarita", True),
        ("Palermo", False),
        ("San Telmo", False),
    ]
    assert (cola["total"], cola["waiting_verification"]) == (1, 2)
    resumen = await client.get(f"{API}/admin/locations/pending/summary", headers=admin)
    assert resumen.json() == {"total": 1, "waiting_verification": 2}

    # Con la lista recortada, el listo no se queda afuera y las cuentas son de todos.
    monkeypatch.setattr(locations_app, "_MAX_EN_COLA", 1)
    corta = (await client.get(f"{API}/admin/locations/pending", headers=admin)).json()
    assert [i["city"] for i in corta["items"]] == ["Chacarita"]
    assert (corta["total"], corta["waiting_verification"]) == (1, 2)


async def test_la_cola_muestra_de_quien_es_y_si_el_negocio_esta_verificado(
    client: AsyncClient, session_factory
):
    verificado = await _comercio(client, session_factory, "verificado_cola@staffya.com")
    await _comercio(
        client, session_factory, "sin_verificar_cola@staffya.com", verificado=False, **CHACARITA
    )
    admin = await make_admin(client, session_factory, "admin_cola@staffya.com")

    resp = await client.get(f"{API}/admin/locations/pending", headers=admin)
    assert resp.status_code == 200, resp.text
    cola = resp.json()
    assert (cola["total"], cola["waiting_verification"]) == (1, 1)
    por_barrio = {item["city"]: item for item in cola["items"]}
    assert por_barrio["Palermo"]["business_verified"] is True
    assert por_barrio["Chacarita"]["business_verified"] is False
    assert por_barrio["Palermo"]["company_name"] == "Bar Palermo"
    assert por_barrio["Palermo"]["company_validated_locations"] == 0

    # Con su primer local validado, la sucursal que carga después lo dice.
    await _validar(client, admin, por_barrio["Palermo"])
    sucursal = await client.post(
        f"{API}/companies/me/locations", headers=verificado, json={"name": "Sur", **OTRO_LADO}
    )
    assert sucursal.status_code == 201, sucursal.text
    cola = (await client.get(f"{API}/admin/locations/pending", headers=admin)).json()
    por_barrio = {item["city"]: item for item in cola["items"]}
    assert por_barrio["San Telmo"]["company_validated_locations"] == 1

    # El número para el menú de administración, sin traer la cola.
    resumen = await client.get(f"{API}/admin/locations/pending/summary", headers=admin)
    assert resumen.status_code == 200, resumen.text
    assert resumen.json() == {"total": 1, "waiting_verification": 1}
    de_comercio = await client.get(f"{API}/admin/locations/pending/summary", headers=verificado)
    assert de_comercio.status_code == 403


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


# --- Lo que encontró la revisión: un local validado no se corre de a poco ----

# Unos 28 metros hacia el sur por paso: menos que la tolerancia de «el mismo
# lugar» (30 m).
_PASO = 0.00025


async def test_un_local_validado_no_se_corre_de_a_treinta_metros(
    client: AsyncClient, session_factory, regla_prendida
):
    """Con el punto nuevo guardado en cada paso, la tolerancia se medía contra
    el último y, de a 28 metros, el local validado terminaba a kilómetros sin
    que nadie lo volviera a mirar. Ahora el punto validado no se mueve, y
    apenas lo que llega deja de ser «el mismo lugar», el local vuelve a
    revisión."""
    headers = await _comercio(client, session_factory, "deriva@staffya.com")
    admin = await make_admin(client, session_factory, "admin_deriva@staffya.com")
    [local] = await _locales(client, headers)
    await _validar(client, admin, local)

    for paso in range(1, 41):
        corrido = {**PALERMO, "latitude": PALERMO["latitude"] - _PASO * paso}
        resp = await client.put(
            f"{API}/companies/me/locations/{local['id']}",
            headers=headers,
            json={"name": local["name"], **corrido},
        )
        assert resp.status_code == 200, resp.text
        guardado = resp.json()
        # En ningún momento queda validado un punto que no es el que se validó.
        if guardado["status"] == "validado":
            assert guardado["latitude"] == PALERMO["latitude"], paso
            assert guardado["longitude"] == PALERMO["longitude"], paso

    [final] = await _locales(client, headers)
    assert final["status"] == "en_revision"
    # Y un turno no sale ahí hasta que alguien lo mire de nuevo.
    turno = await client.post(
        f"{API}/shifts", headers=headers, json=_turno(location_id=local["id"])
    )
    assert turno.status_code == 400, turno.text


async def test_tampoco_se_corre_guardando_el_perfil(client: AsyncClient, session_factory):
    headers = await _comercio(client, session_factory, "deriva_perfil@staffya.com")
    admin = await make_admin(client, session_factory, "admin_deriva_perfil@staffya.com")
    [local] = await _locales(client, headers)
    await _validar(client, admin, local)

    # Un paso: sigue validado, con el punto que se validó.
    corrido = {**PALERMO, "latitude": PALERMO["latitude"] - _PASO}
    resp = await client.put(
        f"{API}/companies/me/profile", headers=headers, json={"name": "Bar Palermo", **corrido}
    )
    assert resp.status_code == 200, resp.text
    [despues] = await _locales(client, headers)
    assert despues["status"] == "validado"
    assert despues["latitude"] == PALERMO["latitude"]

    # Dos pasos ya no es «el mismo lugar»: vuelve a revisión.
    corrido = {**PALERMO, "latitude": PALERMO["latitude"] - 2 * _PASO}
    resp = await client.put(
        f"{API}/companies/me/profile", headers=headers, json={"name": "Bar Palermo", **corrido}
    )
    assert resp.status_code == 200, resp.text
    [despues] = await _locales(client, headers)
    assert despues["status"] == "en_revision"


async def test_un_rechazado_no_vuelve_solo_a_la_cola_por_guardar_el_perfil(
    client: AsyncClient, session_factory
):
    headers = await _comercio(client, session_factory, "rechazado_quieto@staffya.com")
    admin = await make_admin(client, session_factory, "admin_rechazado_quieto@staffya.com")
    [local] = await _locales(client, headers)
    rechazo = await client.post(
        f"{API}/admin/locations/{local['id']}/reject",
        headers=admin,
        json={**_lugar(local), "reason": "No encontramos ese local en esa dirección."},
    )
    assert rechazo.status_code == 200, rechazo.text

    # Cambia la descripción, no la dirección.
    resp = await client.put(
        f"{API}/companies/me/profile",
        headers=headers,
        json={"name": "Bar Palermo", "description": "Vermut y picadas.", **PALERMO},
    )
    assert resp.status_code == 200, resp.text
    [despues] = await _locales(client, headers)
    assert despues["status"] == "rechazado"


# --- Lo que encontró la revisión: validar y mudar a la vez -------------------


async def _local_principal(session_factory, email: str) -> tuple[UUID, UUID]:
    """(id del comercio, id de su local principal)."""
    from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository

    async with session_factory() as session:
        user = await SqlAlchemyUserRepository(session).get_by_email(email)
        perfil = await SqlAlchemyCompanyProfileRepository(session).get_by_user_id(user.id)
        [local] = await SqlAlchemyCompanyLocationRepository(session).list_by_company(perfil.id)
        return perfil.id, local.id


def _justo_antes_de_escribir(session, otro_pedido) -> None:
    """Mete otro pedido entre la lectura y la escritura de un guardado: la
    ventana que sólo se abre con dos pedidos de verdad a la vez."""
    pendiente = [otro_pedido]

    @event.listens_for(session.sync_session, "before_flush")
    def _meter(_session, _flush_context, _instances) -> None:
        if pendiente:
            await_only(pendiente.pop()())


async def test_si_el_comercio_muda_el_local_mientras_lo_validan_no_queda_validado(
    client: AsyncClient, session_factory
):
    """La administración ya leyó «Honduras 5000» y va a guardar «validado»;
    en ese instante el comercio guarda «Defensa 900». El UPDATE de la
    validación sólo escribe el estado (lo único que cambió para ella): sin la
    versión, quedaba validada una dirección que nadie miró."""
    headers = await _comercio(client, session_factory, "carrera_a@staffya.com")
    _, local_id = await _local_principal(session_factory, "carrera_a@staffya.com")

    async def el_comercio_se_muda() -> None:
        async with session_factory() as otra:
            repo = SqlAlchemyCompanyLocationRepository(otra)
            local = await repo.get(local_id)
            local.mudar(**OTRO_LADO)
            await repo.update(local)

    async with session_factory() as s_admin:
        de_admin = SqlAlchemyCompanyLocationRepository(s_admin)
        visto_por_admin = await de_admin.get(local_id)
        visto_por_admin.validar(admin_id=uuid4(), now=datetime.now(timezone.utc))
        _justo_antes_de_escribir(s_admin, el_comercio_se_muda)
        with pytest.raises(CompanyLocationChangedError):
            await de_admin.update(visto_por_admin)

    [final] = await _locales(client, headers)
    assert (final["status"], final["address"]) == ("en_revision", OTRO_LADO["address"])


async def test_si_lo_validan_mientras_el_comercio_lo_edita_no_queda_validado_lo_nuevo(
    client: AsyncClient, session_factory
):
    """Al revés: el comercio ya leyó su local en revisión y va a guardar la
    mudanza; en ese instante la administración lo valida. Para el guardado del
    comercio el estado «no cambió» (era y sigue «en revisión») y no lo manda:
    sin la versión, quedaba la dirección nueva como validada."""
    headers = await _comercio(client, session_factory, "carrera_b@staffya.com")
    _, local_id = await _local_principal(session_factory, "carrera_b@staffya.com")

    async def la_administracion_valida() -> None:
        async with session_factory() as otra:
            repo = SqlAlchemyCompanyLocationRepository(otra)
            local = await repo.get(local_id)
            local.validar(admin_id=uuid4(), now=datetime.now(timezone.utc))
            await repo.update(local)

    async with session_factory() as s_comercio:
        del_comercio = SqlAlchemyCompanyLocationRepository(s_comercio)
        el_del_comercio = await del_comercio.get(local_id)
        el_del_comercio.mudar(**OTRO_LADO)
        _justo_antes_de_escribir(s_comercio, la_administracion_valida)
        with pytest.raises(CompanyLocationChangedError):
            await del_comercio.update(el_del_comercio)

    [final] = await _locales(client, headers)
    assert (final["status"], final["address"]) == ("validado", PALERMO["address"])


async def test_una_validacion_con_una_lectura_vieja_no_pisa_la_mudanza(
    client: AsyncClient, session_factory
):
    """La ventana grande: la administración leyó, el comercio mudó el local y
    recién después ella guardó. Antes se guardaba lo que ella había leído y
    la mudanza se perdía sin aviso."""
    headers = await _comercio(client, session_factory, "carrera_c@staffya.com")
    _, local_id = await _local_principal(session_factory, "carrera_c@staffya.com")

    async with session_factory() as s_admin, session_factory() as s_comercio:
        de_admin = SqlAlchemyCompanyLocationRepository(s_admin)
        del_comercio = SqlAlchemyCompanyLocationRepository(s_comercio)
        visto_por_admin = await de_admin.get(local_id)
        el_del_comercio = await del_comercio.get(local_id)

        el_del_comercio.mudar(**OTRO_LADO)
        await del_comercio.update(el_del_comercio)

        visto_por_admin.validar(admin_id=uuid4(), now=datetime.now(timezone.utc))
        with pytest.raises(CompanyLocationChangedError):
            await de_admin.update(visto_por_admin)

    [final] = await _locales(client, headers)
    assert (final["status"], final["address"]) == ("en_revision", OTRO_LADO["address"])


class _RepoConAlguienEnElMedio(SqlAlchemyCompanyLocationRepository):
    """Justo antes del primer guardado, otro pedido hace lo suyo."""

    def __init__(self, session, en_el_medio) -> None:
        super().__init__(session)
        self._en_el_medio = en_el_medio

    async def _una_vez(self) -> None:
        if self._en_el_medio is not None:
            en_el_medio, self._en_el_medio = self._en_el_medio, None
            await en_el_medio()

    async def add(self, location: CompanyLocation) -> CompanyLocation:
        await self._una_vez()
        return await super().add(location)

    async def update(self, location: CompanyLocation) -> CompanyLocation:
        await self._una_vez()
        return await super().update(location)


async def test_guardar_el_perfil_justo_cuando_lo_validan_vuelve_a_mirar_y_no_pisa(
    client: AsyncClient, session_factory
):
    """El comercio guarda el perfil con otra dirección en el mismo momento en
    que, desde otra pestaña, le cambia el nombre al local y la administración
    lo valida. El guardado choca, vuelve a leer y decide sobre lo que hay: el
    local queda con la dirección nueva y en revisión, **y con el nombre que
    le pusieron en el medio** (sin la versión, se guardaba encima lo que se
    había leído antes y el nombre nuevo se perdía)."""
    headers = await _comercio(client, session_factory, "carrera_perfil@staffya.com")
    comercio_id, local_id = await _local_principal(session_factory, "carrera_perfil@staffya.com")

    async def en_el_medio() -> None:
        async with session_factory() as otra:
            repo = SqlAlchemyCompanyLocationRepository(otra)
            local = await repo.get(local_id)
            local.renombrar("Casa central")
            local = await repo.update(local)
            local.validar(admin_id=uuid4(), now=datetime.now(timezone.utc))
            await repo.update(local)

    guardados = []

    class _Contando(_RepoConAlguienEnElMedio):
        async def update(self, location: CompanyLocation) -> CompanyLocation:
            guardados.append(location.version)
            return await super().update(location)

    async with session_factory() as session:
        perfil = await SqlAlchemyCompanyProfileRepository(session).get_by_id(comercio_id)
        perfil.address, perfil.city = OTRO_LADO["address"], OTRO_LADO["city"]
        perfil.latitude, perfil.longitude = OTRO_LADO["latitude"], OTRO_LADO["longitude"]
        await sincronizar_local_principal(_Contando(session, en_el_medio), perfil)

    # Dos intentos: el primero chocó con lo que pasó en el medio.
    assert len(guardados) == 2 and guardados[0] < guardados[1]
    [final] = await _locales(client, headers)
    assert (final["status"], final["address"]) == ("en_revision", OTRO_LADO["address"])
    assert final["name"] == "Casa central"


async def test_cambiar_la_direccion_del_perfil_sin_el_punto_tambien_manda_a_revision(
    client: AsyncClient, session_factory
):
    """Un pedido armado a mano: la dirección escrita cambia y el punto no
    viaja. El perfil quedaba mostrando «Calle Falsa 123» y el local seguía
    «validado» en la dirección de antes."""
    headers = await _comercio(client, session_factory, "sin_punto@staffya.com")
    admin = await make_admin(client, session_factory, "admin_sin_punto@staffya.com")
    [local] = await _locales(client, headers)
    await _validar(client, admin, local)

    resp = await client.put(
        f"{API}/companies/me/profile",
        headers=headers,
        json={"name": "Bar Palermo", "address": "Calle Falsa 123", "city": "Palermo"},
    )
    assert resp.status_code == 200, resp.text
    [despues] = await _locales(client, headers)
    assert (despues["status"], despues["address"]) == ("en_revision", "Calle Falsa 123")
    # El punto que tenía, hasta que lo corrijan: quien revisa ve las dos cosas.
    assert despues["latitude"] == PALERMO["latitude"]

    # Sin local principal todavía, una dirección sin punto no crea nada.
    otro = await auth_headers(client, "employer", "sin_punto_nuevo@staffya.com")
    creado = await client.post(
        f"{API}/companies/me/profile",
        headers=otro,
        json={"name": "Bar nuevo", "address": "Thames 1810", "city": "Palermo"},
    )
    assert creado.status_code == 201, creado.text
    assert await _locales(client, otro) == []


async def test_dos_guardados_a_la_vez_no_rompen_ni_dejan_dos_principales(
    client: AsyncClient, session_factory
):
    """Un comercio que todavía no tenía local principal y dos «Guardar» a la
    vez: los dos leen que no hay principal y el segundo chocaba con el índice
    único (un error de la base, sin atajar). Ahora vuelve a leer y usa el que
    ya está."""
    headers = await auth_headers(client, "employer", "doble_guardar@staffya.com")
    creado = await client.post(
        f"{API}/companies/me/profile", headers=headers, json={"name": "Bar sin dirección"}
    )
    assert creado.status_code == 201, creado.text
    assert await _locales(client, headers) == []
    comercio_id = UUID(creado.json()["id"])

    async def el_otro_guardar() -> None:
        async with session_factory() as otra:
            await SqlAlchemyCompanyLocationRepository(otra).add(
                CompanyLocation(company_id=comercio_id, name="Palermo", is_main=True, **PALERMO)
            )

    async with session_factory() as session:
        perfil = await SqlAlchemyCompanyProfileRepository(session).get_by_id(comercio_id)
        perfil.address, perfil.city = PALERMO["address"], PALERMO["city"]
        perfil.latitude, perfil.longitude = PALERMO["latitude"], PALERMO["longitude"]
        local = await sincronizar_local_principal(
            _RepoConAlguienEnElMedio(session, el_otro_guardar), perfil
        )
    assert local is not None and local.status is LocationStatus.EN_REVISION

    locales = await _locales(client, headers)
    assert [(loc["is_main"], loc["address"]) for loc in locales] == [(True, PALERMO["address"])]


# --- La regla del turno ------------------------------------------------------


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


# --- Qué pide el servidor para publicar (lo lee la pantalla) ---


async def test_las_reglas_de_publicar_dicen_si_la_regla_esta_prendida(
    client: AsyncClient, session_factory, monkeypatch
):
    comercio = await _comercio(client, session_factory, "reglas@bar.com")

    resp = await client.get(f"{API}/shifts/publish-rules", headers=comercio)
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"locales_validados_obligatorio": False}

    monkeypatch.setattr(settings, "locales_validados_obligatorio", True)
    resp = await client.get(f"{API}/shifts/publish-rules", headers=comercio)
    assert resp.json() == {"locales_validados_obligatorio": True}


async def test_las_reglas_de_publicar_son_solo_del_comercio(client: AsyncClient):
    assert (await client.get(f"{API}/shifts/publish-rules")).status_code == 401
    trabajador = await auth_headers(client, "worker", "reglas-trabajador@bar.com")
    resp = await client.get(f"{API}/shifts/publish-rules", headers=trabajador)
    assert resp.status_code == 403
