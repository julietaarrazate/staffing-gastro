"""Los datos de la pantalla «Personas» (pedido de Abril, 2026-12-29): lo que
trae cada fila de `GET /admin/users` (oficio principal y oficios, rubro del
comercio, zona, última actividad y si necesita atención), el orden (primero
las que necesitan atención) y los números del resumen (`GET /admin/stats`).

No se guarda nada nuevo de nadie: todo sale de lo que ya está en la base.
"""

from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.identity.application.services import TEST_ACCOUNT_EMAILS
from app.modules.identity.domain.value_objects import UserRole, UserStatus
from app.modules.identity.infrastructure.models import UserModel
from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository
from app.modules.shift.infrastructure.models import ShiftModel
from tests.conftest import (
    auth_headers,
    confirm_email,
    count_queries,
    login,
    make_admin,
    register_user,
)

pytestmark = pytest.mark.asyncio

API = "/api/v1"


async def _cuenta(
    client: AsyncClient,
    session_factory: async_sessionmaker[AsyncSession],
    email: str,
    *,
    role: str = "worker",
    nombre: str = "Persona Prueba",
    confirmada: bool = True,
) -> dict:
    """Una cuenta con sesión. Por defecto con el email confirmado, que es lo
    normal: las pruebas de «necesita atención» lo dejan sin confirmar."""
    await register_user(client, email=email, full_name=nombre, role=role)
    sesion = await login(client, email)
    if confirmada:
        await confirm_email(session_factory, email)
    return {
        "headers": {"Authorization": f"Bearer {sesion['access_token']}"},
        "email": email,
        "id": sesion["user"]["id"],
    }


async def _perfil_trabajador(client: AsyncClient, cuenta: dict, **datos) -> None:
    payload = {"skills": ["mozo"], "city": "Palermo", **datos}
    resp = await client.post(f"{API}/workers/me/profile", headers=cuenta["headers"], json=payload)
    assert resp.status_code == 201, resp.text


async def _perfil_comercio(client: AsyncClient, cuenta: dict, **datos) -> None:
    payload = {"name": "Bodegón Don Pepe", "city": "Palermo", **datos}
    resp = await client.post(
        f"{API}/companies/me/profile", headers=cuenta["headers"], json=payload
    )
    assert resp.status_code == 201, resp.text


async def _turno_publicado(client: AsyncClient, comercio: dict, **cambios) -> str:
    inicio = datetime.now(UTC) + timedelta(days=1)
    payload = {
        "position": "mozo",
        "quantity": 1,
        "start_at": inicio.isoformat(),
        "end_at": (inicio + timedelta(hours=6)).isoformat(),
        "pay_amount": "70000.00",
        "city": "Palermo",
        **cambios,
    }
    creado = await client.post(f"{API}/shifts", headers=comercio["headers"], json=payload)
    assert creado.status_code == 201, creado.text
    shift_id = creado.json()["id"]
    publicado = await client.post(
        f"{API}/shifts/{shift_id}/publish", headers=comercio["headers"]
    )
    assert publicado.status_code == 200, publicado.text
    return shift_id


async def _cambiar(session_factory, email: str, **valores) -> None:
    async with session_factory() as session:
        await session.execute(
            update(UserModel).where(UserModel.email == email).values(**valores)
        )
        await session.commit()


async def _en_fila(
    client: AsyncClient, session_factory, prefijo: str, cuentas: tuple[tuple[str, bool], ...]
) -> None:
    """Cuentas de trabajador dadas de alta en ese orden, con un día entre una
    y otra: en la base de las pruebas el alta se guarda al segundo, y dos del
    mismo segundo no tienen un orden fijo."""
    hoy = datetime.now(UTC)
    for i, (nombre, confirmada) in enumerate(cuentas):
        cuenta = await _cuenta(
            client,
            session_factory,
            f"{prefijo}_{nombre.lower()}@test.com",
            nombre=nombre,
            confirmada=confirmada,
        )
        await _cambiar(
            session_factory,
            cuenta["email"],
            created_at=hoy - timedelta(days=40 - i),
        )


async def _de_ver_como(client: AsyncClient, session_factory, admin: dict) -> dict:
    """La cuenta de trabajador de «Ver como», sin la marca de prueba y con el
    email sin confirmar: lo único que la distingue es su dirección, que es
    como se reconocían antes de que existiera la marca."""
    cuentas = (await client.get(f"{API}/admin/test-accounts", headers=admin)).json()
    cuenta = next(c for c in cuentas if c["role"] == UserRole.WORKER.value)
    assert cuenta["email"] in TEST_ACCOUNT_EMAILS
    await _cambiar(session_factory, cuenta["email"], is_test_account=False, is_verified=False)
    return cuenta


async def _comercio_de_ver_como(client: AsyncClient, session_factory, admin: dict) -> dict:
    """La cuenta de comercio de «Ver como», con sesión (la administración
    entra a ella con «Ver como») y sin la marca de prueba: sólo la distingue
    su dirección."""
    cuentas = (await client.get(f"{API}/admin/test-accounts", headers=admin)).json()
    cuenta = next(c for c in cuentas if c["role"] == UserRole.EMPLOYER.value)
    assert cuenta["email"] in TEST_ACCOUNT_EMAILS
    entrar = await client.post(f"{API}/admin/users/{cuenta['id']}/impersonate", headers=admin)
    assert entrar.status_code == 200, entrar.text
    await _cambiar(session_factory, cuenta["email"], is_test_account=False)
    return {**cuenta, "headers": {"Authorization": f"Bearer {entrar.json()['access_token']}"}}


async def _lista(client: AsyncClient, admin: dict, consulta: str = "") -> list[dict]:
    resp = await client.get(f"{API}/admin/users{consulta}", headers=admin)
    assert resp.status_code == 200, resp.text
    return resp.json()


async def _fila(client: AsyncClient, admin: dict, cuenta: dict) -> dict:
    return next(u for u in await _lista(client, admin, "?limit=100") if u["id"] == cuenta["id"])


async def _resumen(client: AsyncClient, admin: dict) -> dict:
    resp = await client.get(f"{API}/admin/stats", headers=admin)
    assert resp.status_code == 200, resp.text
    return resp.json()


# --- Cada fila ----------------------------------------------------------------


async def test_fila_de_quien_trabaja_oficio_principal_oficios_y_zona(client, session_factory):
    admin = await make_admin(client, session_factory, "pl_admin1@test.com")
    ana = await _cuenta(client, session_factory, "pl_ana@test.com", nombre="Ana Barra")
    await _perfil_trabajador(client, ana, skills=["bartender", "mozo"], city="Villa Crespo")

    fila = await _fila(client, admin, ana)

    assert fila["main_skill"] == "bartender"
    assert fila["skills"] == ["bartender", "mozo"]
    assert fila["zone"] == "Villa Crespo"
    assert (fila["company_name"], fila["company_category"]) == (None, None)


async def test_fila_de_quien_no_cargo_el_perfil_va_sin_datos(client, session_factory):
    admin = await make_admin(client, session_factory, "pl_admin2@test.com")
    sin_perfil = await _cuenta(client, session_factory, "pl_sin_perfil@test.com")

    fila = await _fila(client, admin, sin_perfil)

    assert (fila["main_skill"], fila["skills"], fila["zone"]) == (None, [], None)
    assert fila["last_activity_at"] is None


async def test_fila_del_comercio_rubro_nombre_del_local_y_zona(client, session_factory):
    admin = await make_admin(client, session_factory, "pl_admin3@test.com")
    con_rubro = await _cuenta(
        client, session_factory, "pl_bar@test.com", role="employer", nombre="Pepe Dueño"
    )
    await _perfil_comercio(
        client, con_rubro, name="Bar La Esquina", category="bar", city="Almagro"
    )
    sin_rubro = await _cuenta(client, session_factory, "pl_sin_rubro@test.com", role="employer")
    await _perfil_comercio(client, sin_rubro, name="Local Nuevo")

    fila = await _fila(client, admin, con_rubro)
    assert fila["company_name"] == "Bar La Esquina"
    assert fila["company_category"] == "bar"
    assert fila["zone"] == "Almagro"
    assert (fila["main_skill"], fila["skills"]) == (None, [])
    # El rubro es opcional en el perfil: si no lo cargó, va vacío.
    assert (await _fila(client, admin, sin_rubro))["company_category"] is None


async def test_la_ultima_actividad_viene_en_toda_la_lista(client, session_factory):
    """Lo mismo que ya miraba «Inactivos» (postularse o tener un turno, quien
    trabaja; publicar, el comercio), ahora sin pedir ese filtro."""
    admin = await make_admin(client, session_factory, "pl_admin4@test.com")
    comercio = await _cuenta(client, session_factory, "pl_publica@test.com", role="employer")
    await _perfil_comercio(client, comercio)
    turno = await _turno_publicado(client, comercio)
    se_postulo = await _cuenta(client, session_factory, "pl_postula@test.com")
    await _perfil_trabajador(client, se_postulo)
    postulacion = await client.post(
        f"{API}/applications/shifts/{turno}", headers=se_postulo["headers"]
    )
    assert postulacion.status_code == 201, postulacion.text
    quieta = await _cuenta(client, session_factory, "pl_quieta@test.com")
    await _perfil_trabajador(client, quieta)

    hace_un_rato = datetime.now(UTC).replace(tzinfo=None) - timedelta(minutes=5)

    def cuando(fila: dict) -> datetime:
        return datetime.fromisoformat(fila["last_activity_at"]).replace(tzinfo=None)

    assert cuando(await _fila(client, admin, comercio)) > hace_un_rato
    assert cuando(await _fila(client, admin, se_postulo)) > hace_un_rato
    assert (await _fila(client, admin, quieta))["last_activity_at"] is None


async def test_la_ficha_trae_los_mismos_datos_de_la_fila(client, session_factory):
    admin = await make_admin(client, session_factory, "pl_admin5@test.com")
    ana = await _cuenta(client, session_factory, "pl_ficha@test.com", confirmada=False)
    await _perfil_trabajador(client, ana, skills=["cocinero"], city="Boedo")

    ficha = (await client.get(f"{API}/admin/users/{ana['id']}", headers=admin)).json()

    assert ficha["user"]["main_skill"] == "cocinero"
    assert ficha["user"]["zone"] == "Boedo"
    assert ficha["user"]["needs_attention"] is True


async def test_las_acciones_no_mandan_datos_del_perfil_que_no_leyeron(client, session_factory):
    """Suspender o verificar contestan la cuenta, sin leer su perfil: no
    mandan un «sin oficio» ni un «no necesita atención» que no miraron."""
    admin = await make_admin(client, session_factory, "pl_admin13@test.com")
    ana = await _cuenta(client, session_factory, "pl_accion@test.com", confirmada=False)
    await _perfil_trabajador(client, ana, skills=["cocinero"])

    verificada = await client.post(f"{API}/admin/users/{ana['id']}/verify", headers=admin)

    assert verificada.status_code == 200, verificada.text
    assert verificada.json()["is_verified"] is True
    assert not {"main_skill", "skills", "zone", "needs_attention"} & verificada.json().keys()
    # La lista, que sí los lee, ya no la marca.
    fila = await _fila(client, admin, ana)
    assert (fila["main_skill"], fila["needs_attention"]) == ("cocinero", False)


# --- Necesita atención --------------------------------------------------------


async def test_necesita_atencion_es_el_email_sin_confirmar(client, session_factory):
    """La misma cuenta que «Hoy en números» cuenta como «sin confirmar»: de
    una persona (no admin), activa y real."""
    admin = await make_admin(client, session_factory, "pl_admin6@test.com")
    falta = await _cuenta(client, session_factory, "pl_falta@test.com", confirmada=False)
    comercio = await _cuenta(
        client, session_factory, "pl_falta_emp@test.com", role="employer", confirmada=False
    )
    lista = await _cuenta(client, session_factory, "pl_confirmada@test.com")
    suspendida = await _cuenta(client, session_factory, "pl_susp@test.com", confirmada=False)
    await _cambiar(session_factory, suspendida["email"], status=UserStatus.SUSPENDED.value)
    de_prueba = await _cuenta(client, session_factory, "pl_prueba@test.com", confirmada=False)
    await _cambiar(session_factory, de_prueba["email"], is_test_account=True)
    de_ver_como = await _de_ver_como(client, session_factory, admin)
    await _cambiar(session_factory, "pl_admin6@test.com", is_verified=False)

    filas = {u["id"]: u for u in await _lista(client, admin, "?limit=100")}

    assert filas[falta["id"]]["needs_attention"] is True
    assert filas[comercio["id"]]["needs_attention"] is True
    for cuenta in (lista, suspendida, de_prueba, de_ver_como):
        assert filas[cuenta["id"]]["needs_attention"] is False, cuenta["email"]
    la_admin = next(u for u in filas.values() if u["role"] == UserRole.ADMIN.value)
    assert (la_admin["is_verified"], la_admin["needs_attention"]) == (False, False)

    # El resumen cuenta exactamente las filas marcadas, y es el número de «Hoy».
    resumen = await _resumen(client, admin)
    hoy = (await client.get(f"{API}/admin/today-numbers", headers=admin)).json()
    assert resumen["needs_attention_count"] == 2
    assert resumen["needs_attention_count"] == sum(u["needs_attention"] for u in filas.values())
    assert resumen["needs_attention_count"] == hoy["unconfirmed_accounts"]


async def test_primero_las_que_necesitan_atencion_sin_cambiar_el_resto(client, session_factory):
    """El orden lo da la base (la lista se pagina ahí): arriba las que
    necesitan atención, y adentro de cada grupo como antes, la más nueva
    primero. Una página no puede traer una fila que a la anterior le faltó."""
    admin = await make_admin(client, session_factory, "pl_admin7@test.com")
    await _en_fila(
        client,
        session_factory,
        "pl_orden",
        (("A", True), ("B", False), ("C", True), ("D", False), ("E", True)),
    )

    def nombres(filas: list[dict]) -> list[str]:
        return [u["full_name"] for u in filas if u["role"] == "worker"]

    assert nombres(await _lista(client, admin, "?role=worker")) == ["D", "B", "E", "C", "A"]
    assert nombres(await _lista(client, admin, "?role=worker&limit=2")) == ["D", "B"]
    assert nombres(await _lista(client, admin, "?role=worker&limit=2&offset=2")) == ["E", "C"]
    assert nombres(await _lista(client, admin, "?role=worker&limit=2&offset=4")) == ["A"]


async def test_una_cuenta_de_prueba_sin_confirmar_no_va_primero(client, session_factory):
    """La base ordena con la misma regla que marca la fila: una cuenta de
    prueba (por la marca o por su dirección) queda en su lugar de siempre."""
    admin = await make_admin(client, session_factory, "pl_admin14@test.com")
    await _en_fila(
        client, session_factory, "pl_noprimero", (("A", True), ("B", False), ("Marcada", False))
    )
    await _cambiar(session_factory, "pl_noprimero_marcada@test.com", is_test_account=True)
    # La de «Ver como» es la más nueva de todas (se crea recién acá).
    de_ver_como = await _de_ver_como(client, session_factory, admin)

    filas = await _lista(client, admin, "?role=worker")

    assert [(u["full_name"], u["needs_attention"]) for u in filas] == [
        ("B", True),
        (de_ver_como["full_name"], False),
        ("Marcada", False),
        ("A", False),
    ]


async def test_el_repositorio_ordena_como_antes_si_no_se_le_pide(client, session_factory):
    await _en_fila(
        client, session_factory, "pl_repo", (("A", True), ("B", False), ("C", True))
    )

    async with session_factory() as session:
        usuarios = SqlAlchemyUserRepository(session)
        como_antes = [u.full_name for u in await usuarios.list_all()]
        con_atencion = [u.full_name for u in await usuarios.list_all(attention_first=True)]
        # La regla del dominio y la de la base marcan a las mismas cuentas.
        marcadas = [u.full_name for u in await usuarios.list_all() if u.awaits_email_confirmation]

    assert como_antes == ["C", "B", "A"]
    assert con_atencion == ["B", "C", "A"]
    assert marcadas == ["B"]


async def test_inactivos_tambien_va_con_atencion_primero(client, session_factory):
    admin = await make_admin(client, session_factory, "pl_admin8@test.com")
    # De más de 14 días las tres, y ninguna hizo nada.
    await _en_fila(
        client, session_factory, "pl_inact", (("A", True), ("B", False), ("C", True))
    )

    filas = await _lista(client, admin, "?inactive_days=14&role=worker")

    assert [u["full_name"] for u in filas] == ["B", "C", "A"]
    assert [u["needs_attention"] for u in filas] == [True, False, False]


# --- El resumen ---------------------------------------------------------------


async def test_resumen_cuantas_personas_hay_por_oficio_principal(client, session_factory):
    """Sólo cuentas reales y activas, como los totales: ni de prueba, ni la
    de «Ver como», ni suspendidas."""
    admin = await make_admin(client, session_factory, "pl_admin9@test.com")
    oficios = (["mozo"], ["mozo", "bartender"], ["mozo", "cocinero"], ["cocinero"])
    for i, skills in enumerate(oficios):
        cuenta = await _cuenta(client, session_factory, f"pl_of{i}@test.com")
        await _perfil_trabajador(client, cuenta, skills=skills)
    await _cuenta(client, session_factory, "pl_of_sin_perfil@test.com")
    suspendida = await _cuenta(client, session_factory, "pl_of_susp@test.com")
    await _perfil_trabajador(client, suspendida, skills=["mozo"])
    await _cambiar(session_factory, suspendida["email"], status=UserStatus.SUSPENDED.value)
    de_prueba = await _cuenta(client, session_factory, "pl_of_prueba@test.com")
    await _perfil_trabajador(client, de_prueba, skills=["mozo"])
    await _cambiar(session_factory, de_prueba["email"], is_test_account=True)
    # La de «Ver como» no tiene perfil: si se contara, iría a «sin oficio».
    await _de_ver_como(client, session_factory, admin)
    # Un comercio no es «quien trabaja», tenga lo que tenga.
    comercio = await _cuenta(client, session_factory, "pl_of_emp@test.com", role="employer")
    await _perfil_comercio(client, comercio)

    resumen = await _resumen(client, admin)

    # Cuenta el primero de cada lista, no cualquiera de los que sabe hacer; y
    # el de más gente va primero.
    assert list(resumen["workers_by_skill"].items()) == [("mozo", 3), ("cocinero", 1)]
    assert resumen["workers_without_skill"] == 1


async def test_resumen_comercios_que_publicaron_en_los_ultimos_siete_dias(client, session_factory):
    """Comercios distintos (no turnos), reales, con algo publicado en los
    últimos 7 días: el mismo número que «Locales activos» de Métricas."""
    admin = await make_admin(client, session_factory, "pl_admin10@test.com")

    async def comercio(email: str, nombre: str) -> dict:
        cuenta = await _cuenta(client, session_factory, email, role="employer")
        await _perfil_comercio(client, cuenta, name=nombre)
        return cuenta

    dos_turnos = await comercio("pl_pub_dos@test.com", "Bar Dos Turnos")
    await _turno_publicado(client, dos_turnos)
    await _turno_publicado(client, dos_turnos)
    uno = await comercio("pl_pub_uno@test.com", "Bar Un Turno")
    await _turno_publicado(client, uno)
    viejo = await comercio("pl_pub_viejo@test.com", "Bar Viejo")
    turno_viejo = await _turno_publicado(client, viejo)
    async with session_factory() as session:
        modelo = await session.get(ShiftModel, UUID(turno_viejo))
        modelo.published_at = datetime.now(UTC) - timedelta(days=10)
        await session.commit()
    await comercio("pl_pub_nunca@test.com", "Bar Sin Turnos")
    de_prueba = await comercio("pl_pub_prueba@test.com", "Bar De Prueba")
    await _turno_publicado(client, de_prueba)
    await _cambiar(session_factory, de_prueba["email"], is_test_account=True)
    de_ver_como = await _comercio_de_ver_como(client, session_factory, admin)
    await _perfil_comercio(client, de_ver_como, name="Bar Ver Como")
    await _turno_publicado(client, de_ver_como)

    resumen = await _resumen(client, admin)
    metricas = (await client.get(f"{API}/admin/period-metrics?period=7", headers=admin)).json()

    assert resumen["companies_published_7d"] == 2
    assert resumen["companies_published_7d"] == metricas["current"]["active_companies"]


# --- Costo y permisos ---------------------------------------------------------


async def test_la_lista_hace_las_mismas_consultas_con_dos_filas_o_con_diez(client, session_factory):
    admin = await make_admin(client, session_factory, "pl_admin11@test.com")

    async def sumar(i: int) -> None:
        comercio = await _cuenta(client, session_factory, f"pl_n_emp{i}@test.com", role="employer")
        await _perfil_comercio(client, comercio, name=f"Bar {i}", category="bar")
        turno = await _turno_publicado(client, comercio)
        trabaja = await _cuenta(
            client, session_factory, f"pl_n_w{i}@test.com", confirmada=i % 2 == 0
        )
        await _perfil_trabajador(client, trabaja)
        await client.post(f"{API}/applications/shifts/{turno}", headers=trabaja["headers"])

    await sumar(0)
    with count_queries(session_factory) as pocas:
        assert len(await _lista(client, admin)) == 3
    for i in range(1, 5):
        await sumar(i)
    with count_queries(session_factory) as muchas:
        assert len(await _lista(client, admin)) == 11

    assert muchas["n"] == pocas["n"]


async def test_el_resumen_hace_las_mismas_consultas_con_pocas_cuentas_o_con_muchas(
    client, session_factory
):
    admin = await make_admin(client, session_factory, "pl_admin12@test.com")
    primera = await _cuenta(client, session_factory, "pl_r0@test.com")
    await _perfil_trabajador(client, primera)
    with count_queries(session_factory) as pocas:
        await _resumen(client, admin)
    for i, oficio in enumerate(("bartender", "cocinero", "mozo", "bachero"), start=1):
        cuenta = await _cuenta(client, session_factory, f"pl_r{i}@test.com", confirmada=False)
        await _perfil_trabajador(client, cuenta, skills=[oficio])
    with count_queries(session_factory) as muchas:
        resumen = await _resumen(client, admin)

    assert sum(resumen["workers_by_skill"].values()) == 5
    assert muchas["n"] == pocas["n"]


@pytest.mark.parametrize("ruta", ["/admin/users", "/admin/stats"])
async def test_solo_la_administracion(client: AsyncClient, ruta: str):
    worker = await auth_headers(client, "worker", f"pl_no_admin{len(ruta)}@test.com")
    assert (await client.get(f"{API}{ruta}", headers=worker)).status_code == 403
    assert (await client.get(f"{API}{ruta}")).status_code == 401
