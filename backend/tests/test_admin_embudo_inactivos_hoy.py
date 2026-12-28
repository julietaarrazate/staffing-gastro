"""Panel de admin, pedido de Julieta (2026-12-19): el embudo de «Métricas»
(`GET /admin/funnel`), el filtro «Inactivos» de «Personas»
(`GET /admin/users?inactive_days=`) y «Hoy en números» de la portada
(`GET /admin/today-numbers`).

Los datos se arman con la API cuando hay endpoint y directo en la base cuando
hay que mover el reloj (alta de hace 40 días, postulación de hace 20)."""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update

from app.modules.admin.application.periods import day_bounds, period_bounds
from app.modules.admin.application.services import TEST_ACCOUNTS
from app.modules.application.infrastructure.models import ShiftApplicationModel
from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.identity.application.services import GUEST_ACCOUNTS
from app.modules.identity.domain.value_objects import UserRole, UserStatus
from app.modules.identity.infrastructure.models import UserModel
from app.modules.shift.infrastructure.models import ShiftModel
from app.modules.verification.infrastructure.models import IdentityClaimModel
from app.modules.worker.infrastructure.models import WorkerProfileModel
from tests.conftest import auth_headers, make_admin, register_user
from tests.test_admin_vivo_metricas import _employer, _published_shift, _set

pytestmark = pytest.mark.asyncio

PALERMO = {"latitude": -34.58, "longitude": -58.43}


def _ago(**kwargs) -> datetime:
    return datetime.now(UTC) - timedelta(**kwargs)


# --- Armado de datos ---------------------------------------------------------


async def _user_id(session_factory, email: str) -> UUID:
    async with session_factory() as session:
        return (
            await session.execute(select(UserModel.id).where(UserModel.email == email))
        ).scalar_one()


async def _user_set(session_factory, email: str, **fields) -> None:
    async with session_factory() as session:
        await session.execute(update(UserModel).where(UserModel.email == email).values(**fields))
        await session.commit()


async def _alta(client, role: str, email: str, *, name: str | None = None) -> None:
    """Sólo el alta: sin perfil, con el email sin confirmar."""
    resp = await register_user(
        client, email=email, role=role, full_name=name or email.split("@")[0]
    )
    assert resp.status_code == 201, resp.text


async def _cuenta_interna(session_factory, role: UserRole, email: str) -> None:
    """Una cuenta de prueba o invitada: la API no deja registrar esos emails,
    así que se crea directo, como las crea el panel."""
    async with session_factory() as session:
        session.add(
            UserModel(
                id=uuid4(),
                email=email,
                hashed_password="x",
                full_name="Cuenta interna",
                role=role.value,
                status=UserStatus.ACTIVE.value,
                is_verified=False,
            )
        )
        await session.commit()


async def _worker(client, session_factory, email: str, *, complete: bool = True) -> dict:
    headers = await auth_headers(client, "worker", email, full_name=email.split("@")[0])
    body = {"skills": ["mozo"], **PALERMO} if complete else {"skills": ["mozo"]}
    resp = await client.post("/api/v1/workers/me/profile", headers=headers, json=body)
    assert resp.status_code == 201, resp.text
    return headers


async def _claim(session_factory, email: str, claim_type: str, status: str) -> None:
    async with session_factory() as session:
        user_id = (
            await session.execute(select(UserModel.id).where(UserModel.email == email))
        ).scalar_one()
        session.add(
            IdentityClaimModel(
                id=uuid4(),
                user_id=user_id,
                claim_type=claim_type,
                status=status,
                submitted_at=datetime.now(UTC),
            )
        )
        await session.commit()


async def _profile_id(session_factory, model, email: str) -> UUID:
    async with session_factory() as session:
        return (
            await session.execute(
                select(model.id).join(UserModel, UserModel.id == model.user_id).where(
                    UserModel.email == email
                )
            )
        ).scalar_one()


async def _apply(client, worker: dict, shift_id: str) -> None:
    resp = await client.post(f"/api/v1/applications/shifts/{shift_id}", headers=worker)
    assert resp.status_code in (200, 201), resp.text


async def _set_application_age(session_factory, email: str, created_at: datetime) -> None:
    profile = await _profile_id(session_factory, WorkerProfileModel, email)
    async with session_factory() as session:
        await session.execute(
            update(ShiftApplicationModel)
            .where(ShiftApplicationModel.worker_profile_id == profile)
            .values(created_at=created_at)
        )
        await session.commit()


async def _admin(client, session_factory, email: str) -> dict:
    return await make_admin(client, session_factory, email)


# --- Embudo ------------------------------------------------------------------


def _by_key(steps: list[dict]) -> dict[str, dict]:
    return {s["key"]: s for s in steps}


async def test_embudo_solo_admin(client: AsyncClient):
    assert (await client.get("/api/v1/admin/funnel")).status_code == 401
    worker = await auth_headers(client, "worker", "emb_noadmin@test.com")
    assert (await client.get("/api/v1/admin/funnel", headers=worker)).status_code == 403


@pytest.mark.parametrize("period", ["0", "14", "abc"])
async def test_embudo_rechaza_periodos_que_no_son_7_o_30(client, session_factory, period):
    admin = await _admin(client, session_factory, f"emb_422_{period}@test.com")
    resp = await client.get(f"/api/v1/admin/funnel?period={period}", headers=admin)
    assert resp.status_code == 422


async def test_embudo_sin_altas_no_inventa_porcentajes(client, session_factory):
    admin = await _admin(client, session_factory, "emb_vacio@test.com")
    body = (await client.get("/api/v1/admin/funnel?period=7", headers=admin)).json()
    assert [s["key"] for s in body["workers"]] == [
        "signups",
        "email_confirmed",
        "profile_complete",
        "first_application",
        "first_shift_confirmed",
    ]
    assert [s["key"] for s in body["employers"]] == [
        "signups",
        "email_confirmed",
        "profile_created",
        "first_shift_published",
        "first_shift_covered",
    ]
    # La verificación va aparte: no es un paso del embudo.
    assert [s["key"] for s in body["workers_verification"]] == [
        "identity_submitted",
        "identity_verified",
    ]
    assert [s["key"] for s in body["employers_verification"]] == [
        "verification_submitted",
        "verified",
    ]
    for step in (
        body["workers"]
        + body["employers"]
        + body["workers_verification"]
        + body["employers_verification"]
    ):
        assert step["count"] == 0
        assert step["pct_of_previous"] is None and step["pct_of_signups"] is None


async def test_embudo_de_trabajadores_cuenta_cada_paso(client, session_factory):
    """Cada paso cuenta lo que dice, contado a mano."""
    admin = await _admin(client, session_factory, "emb_wx_admin@test.com")
    bar = await _employer(client, "emb_wx_bar@test.com", "Bar Exacto")
    turno = await _published_shift(client, bar)

    # a: alta. b: + email. c: + perfil y postulación, sin documento. d: + identidad
    # enviada. e: + verificada. f: + postulación. g: + turno confirmado.
    # h: confirmó y canceló. i: se postuló sin confirmar el email.
    nombres = "abcdefghi"
    for n in nombres:
        await _worker(client, session_factory, f"wx_{n}@test.com")
    for n in "bcdefgh":
        await _user_set(session_factory, f"wx_{n}@test.com", is_verified=True)
    # `c` no tiene identidad; d..h la enviaron; e..h, verificada.
    for n in "defgh":
        await _claim(
            session_factory,
            f"wx_{n}@test.com",
            "documento_verificado",
            "pendiente" if n == "d" else "verificada",
        )
    for n in "cfghi":
        headers = await _login(client, f"wx_{n}@test.com")
        await _apply(client, headers, turno)
    perfil_g = await _profile_id(session_factory, WorkerProfileModel, "wx_g@test.com")
    await _set(
        session_factory,
        turno,
        worker_profile_id=perfil_g,
        status="confirmado",
        confirmed_at=_ago(minutes=5),
        first_confirmed_at=_ago(minutes=5),
    )
    perfil_h = await _profile_id(session_factory, WorkerProfileModel, "wx_h@test.com")
    async with session_factory() as session:
        await session.execute(
            update(ShiftApplicationModel)
            .where(ShiftApplicationModel.worker_profile_id == perfil_h)
            .values(status="desasignada", motivo="cancelacion")
        )
        await session.commit()

    body = (await client.get("/api/v1/admin/funnel?period=7", headers=admin)).json()
    steps = _by_key(body["workers"])
    assert {k: v["count"] for k, v in steps.items()} == {
        "signups": 9,
        "email_confirmed": 7,  # b..h
        "profile_complete": 7,  # todos con zona y oficio: nadie se cae acá
        "first_application": 4,  # c (sin documento), f, g, h (i no pasó el email)
        "first_shift_confirmed": 2,  # g (hoy) y h (la dejó)
    }
    verificacion = _by_key(body["workers_verification"])
    assert {k: v["count"] for k, v in verificacion.items()} == {
        "identity_submitted": 5,  # d..h, sobre los 7 con perfil completo
        "identity_verified": 4,  # e..h
    }
    assert verificacion["identity_submitted"]["pct_of_previous"] == pytest.approx(5 / 7 * 100)
    assert verificacion["identity_verified"]["pct_of_previous"] == pytest.approx(4 / 7 * 100)
    assert verificacion["identity_verified"]["pct_of_signups"] == pytest.approx(4 / 9 * 100)
    ultimo = steps["first_shift_confirmed"]
    assert ultimo["pct_of_previous"] == pytest.approx(2 / 4 * 100)
    assert ultimo["pct_of_signups"] == pytest.approx(2 / 9 * 100)
    assert steps["signups"]["pct_of_previous"] is None
    assert steps["signups"]["pct_of_signups"] == pytest.approx(100.0)
    assert steps["email_confirmed"]["pct_of_previous"] == pytest.approx(7 / 9 * 100)


async def test_embudo_postularse_no_exige_documento(client, session_factory):
    """Postularse es libre: un trabajador con perfil completo que se postula
    sin enviar documento cuenta en «primera postulación» y no en verificación."""
    admin = await _admin(client, session_factory, "emb_sd_admin@test.com")
    bar = await _employer(client, "emb_sd_bar@test.com", "Bar Sin Documento")
    turno = await _published_shift(client, bar)
    headers = await _worker(client, session_factory, "sd_w@test.com")
    await _user_set(session_factory, "sd_w@test.com", is_verified=True)
    await _apply(client, headers, turno)

    body = (await client.get("/api/v1/admin/funnel?period=7", headers=admin)).json()
    steps = _by_key(body["workers"])
    assert steps["profile_complete"]["count"] == 1
    assert steps["first_application"]["count"] == 1
    assert steps["first_application"]["pct_of_previous"] == pytest.approx(100.0)
    assert [s["count"] for s in body["workers_verification"]] == [0, 0]


async def _login(client, email: str) -> dict:
    from tests.conftest import login

    tokens = await login(client, email)
    return {"Authorization": f"Bearer {tokens['access_token']}"}


async def test_embudo_de_trabajadores_deja_afuera_pruebas_invitadas_admins_y_otros_periodos(
    client, session_factory
):
    admin = await _admin(client, session_factory, "emb_wf_admin@test.com")
    await _alta(client, "worker", "wf_real@test.com")
    await _cuenta_interna(session_factory, UserRole.WORKER, TEST_ACCOUNTS[UserRole.WORKER][0])
    await _cuenta_interna(session_factory, UserRole.WORKER, GUEST_ACCOUNTS[UserRole.WORKER][0])

    # Hace 10 días: entra en 30, no en 7. Hace 40: en ninguno.
    await _alta(client, "worker", "wf_diez@test.com")
    await _user_set(session_factory, "wf_diez@test.com", created_at=_ago(days=10))
    await _alta(client, "worker", "wf_cuarenta@test.com")
    await _user_set(session_factory, "wf_cuarenta@test.com", created_at=_ago(days=40))

    # Corte en día argentino: el primer día del período empieza a las 03:00 UTC.
    inicio = period_bounds(7, datetime.now(UTC)).current_start
    await _alta(client, "worker", "wf_antes@test.com")
    await _user_set(session_factory, "wf_antes@test.com", created_at=inicio - timedelta(minutes=1))
    await _alta(client, "worker", "wf_despues@test.com")
    await _user_set(session_factory, "wf_despues@test.com", created_at=inicio + timedelta(minutes=1))

    def altas(body):
        return _by_key(body["workers"])["signups"]["count"]

    siete = (await client.get("/api/v1/admin/funnel?period=7", headers=admin)).json()
    treinta = (await client.get("/api/v1/admin/funnel?period=30", headers=admin)).json()
    # 7 días: real + «después del corte». El admin, la de prueba y la
    # invitada no cuentan; tampoco la de hace 10, 40 ni «antes del corte».
    assert altas(siete) == 2
    # 30 días: suma la de hace 10 y la de «antes del corte» (cae dentro).
    assert altas(treinta) == 4


# --- Embudo de comercios -------------------------------------------------------


async def _comercio(client, email: str, *, perfil: bool = True) -> dict:
    headers = await auth_headers(client, "employer", email, full_name=email.split("@")[0])
    if perfil:
        resp = await client.post(
            "/api/v1/companies/me/profile",
            headers=headers,
            json={"name": f"Local {email.split('@')[0]}", "city": "Palermo", **PALERMO},
        )
        assert resp.status_code == 201, resp.text
    return headers


async def _turno_de_cuenta_interna(client, session_factory, email: str) -> None:
    """Un turno publicado de una cuenta de prueba o invitada, que no puede
    iniciar sesión: se registra, se le crea el perfil y se le pasa un turno
    publicado por otro comercio."""
    await _cuenta_interna(session_factory, UserRole.EMPLOYER, email)
    user_id = await _user_id(session_factory, email)
    async with session_factory() as session:
        company = CompanyProfileModel(id=uuid4(), user_id=user_id, name="Cuenta interna")
        session.add(company)
        await session.commit()
        company_id = company.id
    # El comercio auxiliar queda fuera de todo: viejo y con el email confirmado.
    otro_email = f"otro_{uuid4().hex[:8]}@test.com"
    otro = await _comercio(client, otro_email)
    await _user_set(session_factory, otro_email, created_at=_ago(days=400), is_verified=True)
    shift = await _published_shift(client, otro)
    await _set(session_factory, shift, company_id=company_id)


async def test_embudo_de_comercios_cuenta_cada_paso(client, session_factory):
    admin = await _admin(client, session_factory, "emb_c_admin@test.com")

    # a: alta. b: + email. c: + perfil. d: + verificación enviada. e: + verificado.
    # f: + turno publicado. g: + turno cubierto. h: verificado, con un turno que
    # venció con la cuenta suspendida (no cuenta como publicado).
    await _comercio(client, "ec_a@test.com", perfil=False)
    await _comercio(client, "ec_b@test.com", perfil=False)
    for n in "cdefgh":
        await _comercio(client, f"ec_{n}@test.com")
    for n in "bcdefgh":
        await _user_set(session_factory, f"ec_{n}@test.com", is_verified=True)
    for n in "defgh":
        await _claim(
            session_factory,
            f"ec_{n}@test.com",
            "negocio_verificado",
            "pendiente" if n == "d" else "verificada",
        )
    for n in "fgh":
        headers = await _login(client, f"ec_{n}@test.com")
        shift = await _published_shift(client, headers)
        if n == "g":
            await _set(session_factory, shift, first_confirmed_at=_ago(minutes=3))
        if n == "h":
            await _set(session_factory, shift, not_covered_while_suspended=True)

    # Afuera: prueba e invitada (aunque publiquen), y una de hace 40 días.
    for email in (TEST_ACCOUNTS[UserRole.EMPLOYER][0], GUEST_ACCOUNTS[UserRole.EMPLOYER][0]):
        await _turno_de_cuenta_interna(client, session_factory, email)
        await _user_set(session_factory, email, is_verified=True)
    await _comercio(client, "ec_vieja@test.com")
    await _user_set(session_factory, "ec_vieja@test.com", created_at=_ago(days=40))

    body = (await client.get("/api/v1/admin/funnel?period=7", headers=admin)).json()
    steps = _by_key(body["employers"])
    assert {k: v["count"] for k, v in steps.items()} == {
        "signups": 8,
        "email_confirmed": 7,  # b..h
        "profile_created": 6,  # c..h (b no creó el perfil)
        "first_shift_published": 2,  # f, g (h venció con la cuenta suspendida)
        "first_shift_covered": 1,  # g
    }
    verificacion = _by_key(body["employers_verification"])
    assert {k: v["count"] for k, v in verificacion.items()} == {
        "verification_submitted": 5,  # d..h, sobre los 6 con perfil
        "verified": 4,  # e..h
    }
    assert verificacion["verified"]["pct_of_previous"] == pytest.approx(4 / 6 * 100)
    assert verificacion["verified"]["pct_of_signups"] == pytest.approx(50.0)
    assert steps["first_shift_covered"]["pct_of_previous"] == pytest.approx(50.0)
    assert steps["first_shift_covered"]["pct_of_signups"] == pytest.approx(12.5)
    # Los trabajadores no se mezclan con los comercios.
    assert _by_key(body["workers"])["signups"]["count"] == 0


async def test_embudo_hace_consultas_fijas_no_una_por_cuenta(client, session_factory):
    from tests.test_shift import _count_queries

    admin = await _admin(client, session_factory, "emb_q_admin@test.com")
    for n in range(6):
        await _alta(client, "worker", f"emb_q_w{n}@test.com")
        await _alta(client, "employer", f"emb_q_e{n}@test.com")
    with _count_queries(session_factory) as pocas:
        assert (await client.get("/api/v1/admin/funnel?period=30", headers=admin)).status_code == 200
    for n in range(6, 18):
        await _alta(client, "worker", f"emb_q_w{n}@test.com")
        await _alta(client, "employer", f"emb_q_e{n}@test.com")
    with _count_queries(session_factory) as muchas:
        assert (await client.get("/api/v1/admin/funnel?period=30", headers=admin)).status_code == 200
    assert muchas["n"] == pocas["n"]


# --- Inactivos -----------------------------------------------------------------


async def _inactive(client, admin, days: int, extra: str = "") -> list[dict]:
    resp = await client.get(f"/api/v1/admin/users?inactive_days={days}{extra}", headers=admin)
    assert resp.status_code == 200, resp.text
    return resp.json()


async def _armar_inactivos(client, session_factory):
    """Cuentas de hace 40 días con distinta actividad, y una nueva."""
    bar = await _employer(client, "ina_bar@test.com", "Bar Inactivos")
    turno = await _published_shift(client, bar)
    # Trabajadores: nunca / postuló hace 10 / postuló hace 20 / postuló hace 40.
    for n in ("nunca", "diez", "veinte", "cuarenta", "asignado", "nuevo", "suspendido"):
        await _worker(client, session_factory, f"ina_{n}@test.com")
    for n in ("diez", "veinte", "cuarenta"):
        headers = await _login(client, f"ina_{n}@test.com")
        await _apply(client, headers, turno)
    await _set_application_age(session_factory, "ina_diez@test.com", _ago(days=10))
    await _set_application_age(session_factory, "ina_veinte@test.com", _ago(days=20))
    await _set_application_age(session_factory, "ina_cuarenta@test.com", _ago(days=40))
    # «asignado»: sin postular, tiene un turno que le asignaron hace 5 días.
    perfil = await _profile_id(session_factory, WorkerProfileModel, "ina_asignado@test.com")
    asignado = await _published_shift(client, bar)
    await _set(
        session_factory,
        asignado,
        worker_profile_id=perfil,
        status="asignado",
        first_assigned_at=_ago(days=5),
        start_at=_ago(days=1) + timedelta(days=60),
        end_at=_ago(days=1) + timedelta(days=60, hours=6),
    )
    for n in ("nunca", "diez", "veinte", "cuarenta", "asignado", "suspendido"):
        await _user_set(session_factory, f"ina_{n}@test.com", created_at=_ago(days=40))
    await _user_set(session_factory, "ina_suspendido@test.com", status=UserStatus.SUSPENDED.value)
    # Comercios: nunca / publicó hace 3 / publicó hace 40.
    for n in ("c_nunca", "c_tres", "c_cuarenta"):
        await _comercio(client, f"ina_{n}@test.com")
    for n in ("c_tres", "c_cuarenta"):
        headers = await _login(client, f"ina_{n}@test.com")
        shift = await _published_shift(client, headers)
        await _set(
            session_factory,
            shift,
            published_at=_ago(days=3 if n == "c_tres" else 40),
        )
    for n in ("c_nunca", "c_tres", "c_cuarenta"):
        await _user_set(session_factory, f"ina_{n}@test.com", created_at=_ago(days=60))
    # El bar que armó el turno es nuevo: no entra. Tampoco prueba, invitada ni admin.
    await _cuenta_interna(session_factory, UserRole.WORKER, TEST_ACCOUNTS[UserRole.WORKER][0])
    await _user_set(
        session_factory, TEST_ACCOUNTS[UserRole.WORKER][0], created_at=_ago(days=90)
    )


async def test_inactivos_lista_a_quien_no_hizo_nada_en_el_lapso(client, session_factory):
    admin = await _admin(client, session_factory, "ina_admin@test.com")
    await _user_set(session_factory, "ina_admin@test.com", created_at=_ago(days=90))
    await _armar_inactivos(client, session_factory)

    catorce = {u["email"]: u for u in await _inactive(client, admin, 14)}
    assert set(catorce) == {
        "ina_nunca@test.com",  # nunca se postuló
        "ina_veinte@test.com",  # su última postulación fue hace 20 días
        "ina_cuarenta@test.com",
        "ina_c_nunca@test.com",  # nunca publicó
        "ina_c_cuarenta@test.com",  # publicó hace 40 días
    }
    treinta = {u["email"]: u for u in await _inactive(client, admin, 30)}
    assert set(treinta) == {
        "ina_nunca@test.com",
        "ina_cuarenta@test.com",
        "ina_c_nunca@test.com",
        "ina_c_cuarenta@test.com",
    }

    # La fecha que muestra la fila es la última actividad; «nunca» viene vacío.
    assert catorce["ina_nunca@test.com"]["last_activity_at"] is None
    assert catorce["ina_c_nunca@test.com"]["last_activity_at"] is None
    veinte = datetime.fromisoformat(catorce["ina_veinte@test.com"]["last_activity_at"])
    assert abs((datetime.now(UTC) - veinte.replace(tzinfo=veinte.tzinfo or UTC)).days - 20) <= 1
    pub = datetime.fromisoformat(catorce["ina_c_cuarenta@test.com"]["last_activity_at"])
    assert abs((datetime.now(UTC) - pub.replace(tzinfo=pub.tzinfo or UTC)).days - 40) <= 1


async def test_inactivos_no_incluye_cuentas_nuevas_ni_suspendidas_ni_internas(
    client, session_factory
):
    admin = await _admin(client, session_factory, "ina2_admin@test.com")
    await _user_set(session_factory, "ina2_admin@test.com", created_at=_ago(days=90))
    await _armar_inactivos(client, session_factory)
    emails = {u["email"] for u in await _inactive(client, admin, 14)}
    assert "ina_nuevo@test.com" not in emails  # cuenta de hoy, nunca activa
    assert "ina_bar@test.com" not in emails  # idem
    assert "ina_suspendido@test.com" not in emails
    assert TEST_ACCOUNTS[UserRole.WORKER][0] not in emails
    assert "ina2_admin@test.com" not in emails
    # Ni siquiera con el filtro de estado puesto en suspendidos.
    assert await _inactive(client, admin, 14, "&status=suspended") == []


async def test_inactivos_se_combina_con_rol_busqueda_y_email_confirmado(client, session_factory):
    admin = await _admin(client, session_factory, "ina3_admin@test.com")
    await _armar_inactivos(client, session_factory)
    await _user_set(session_factory, "ina_nunca@test.com", is_verified=True)

    soloTrabajadores = {u["email"] for u in await _inactive(client, admin, 14, "&role=worker")}
    assert soloTrabajadores == {
        "ina_nunca@test.com",
        "ina_veinte@test.com",
        "ina_cuarenta@test.com",
    }
    soloComercios = {u["email"] for u in await _inactive(client, admin, 14, "&role=employer")}
    assert soloComercios == {"ina_c_nunca@test.com", "ina_c_cuarenta@test.com"}
    assert await _inactive(client, admin, 14, "&role=admin") == []

    busqueda = await _inactive(client, admin, 14, "&q=veinte")
    assert [u["email"] for u in busqueda] == ["ina_veinte@test.com"]
    # Email confirmado: sólo `ina_nunca`; sin confirmar, el resto.
    confirmados = {u["email"] for u in await _inactive(client, admin, 14, "&verified=true")}
    assert confirmados == {"ina_nunca@test.com"}
    sin = {u["email"] for u in await _inactive(client, admin, 14, "&verified=false")}
    assert "ina_nunca@test.com" not in sin and "ina_veinte@test.com" in sin


async def test_inactivos_pagina(client, session_factory):
    admin = await _admin(client, session_factory, "ina4_admin@test.com")
    await _armar_inactivos(client, session_factory)
    todos = [u["email"] for u in await _inactive(client, admin, 14)]
    assert len(todos) == 5
    primera = [u["email"] for u in await _inactive(client, admin, 14, "&limit=2&offset=0")]
    segunda = [u["email"] for u in await _inactive(client, admin, 14, "&limit=2&offset=2")]
    tercera = [u["email"] for u in await _inactive(client, admin, 14, "&limit=2&offset=4")]
    assert primera + segunda + tercera == todos


async def test_inactivos_lee_candidatos_por_vueltas_chicas(client, session_factory, monkeypatch):
    """Sin `NOT IN` gigante: los candidatos se leen de a pocos y se descartan
    los activos en memoria. Con vueltas de 2 el resultado y la paginación son
    los mismos que con vueltas grandes."""
    from app.modules.admin.application import services

    admin = await _admin(client, session_factory, "ina5_admin@test.com")
    await _armar_inactivos(client, session_factory)
    grande = [u["email"] for u in await _inactive(client, admin, 14)]
    monkeypatch.setattr(services, "_INACTIVE_PAGE", 2)
    assert [u["email"] for u in await _inactive(client, admin, 14)] == grande
    for offset in range(len(grande) + 1):
        pagina = await _inactive(client, admin, 14, f"&limit=2&offset={offset}")
        assert [u["email"] for u in pagina] == grande[offset : offset + 2]


@pytest.mark.parametrize("dias", ["7", "0", "abc"])
async def test_inactivos_rechaza_lapsos_que_no_son_14_o_30(client, session_factory, dias):
    admin = await _admin(client, session_factory, f"ina_422_{dias}@test.com")
    resp = await client.get(f"/api/v1/admin/users?inactive_days={dias}", headers=admin)
    assert resp.status_code == 422


async def test_lista_sin_el_filtro_no_trae_ultima_actividad(client, session_factory):
    admin = await _admin(client, session_factory, "ina5_admin@test.com")
    await _alta(client, "worker", "ina5_w@test.com")
    rows = (await client.get("/api/v1/admin/users", headers=admin)).json()
    assert rows and all(r["last_activity_at"] is None for r in rows)
    assert all("is_verified" in r for r in rows)


# --- Hoy en números ---------------------------------------------------------------


async def test_hoy_en_numeros_solo_admin(client):
    assert (await client.get("/api/v1/admin/today-numbers")).status_code == 401
    worker = await auth_headers(client, "worker", "hn_noadmin@test.com")
    assert (await client.get("/api/v1/admin/today-numbers", headers=worker)).status_code == 403


async def test_hoy_en_numeros_en_blanco(client, session_factory):
    admin = await _admin(client, session_factory, "hn_vacio@test.com")
    body = (await client.get("/api/v1/admin/today-numbers", headers=admin)).json()
    assert body == {
        "signups_workers": 0,
        "signups_companies": 0,
        "shifts_published": 0,
        "shifts_covered": 0,
        "applications": 0,
        "unconfirmed_accounts": 0,
    }


async def test_hoy_en_numeros_cuenta_el_dia_argentino(client, session_factory):
    admin = await _admin(client, session_factory, "hn_admin@test.com")
    inicio, _ = day_bounds(datetime.now(UTC))

    # Altas de hoy: 2 trabajadores y 1 comercio. Anoche (un minuto antes de la
    # medianoche argentina): no cuentan. Prueba e invitada: tampoco.
    w1 = await _worker(client, session_factory, "hn_w1@test.com")
    w2 = await _worker(client, session_factory, "hn_w2@test.com")
    bar = await _employer(client, "hn_bar@test.com", "Bar Hoy")
    await _alta(client, "worker", "hn_anoche@test.com")
    await _user_set(session_factory, "hn_anoche@test.com", created_at=inicio - timedelta(minutes=1))
    await _cuenta_interna(session_factory, UserRole.WORKER, TEST_ACCOUNTS[UserRole.WORKER][0])
    await _cuenta_interna(session_factory, UserRole.EMPLOYER, GUEST_ACCOUNTS[UserRole.EMPLOYER][0])

    # Turnos: dos publicados hoy (uno cubierto hoy), uno publicado ayer y cubierto
    # hoy (suma a «cubiertos», no a «publicados»), y uno publicado ayer y cubierto
    # ayer (no suma).
    hoy_a = await _published_shift(client, bar)
    hoy_b = await _published_shift(client, bar)
    ayer_cubierto_hoy = await _published_shift(client, bar)
    ayer_cubierto_ayer = await _published_shift(client, bar)
    ayer = inicio - timedelta(hours=2)
    await _set(session_factory, hoy_a, first_confirmed_at=_ago(minutes=2))
    await _set(session_factory, ayer_cubierto_hoy, published_at=ayer, first_confirmed_at=_ago(minutes=1))
    await _set(session_factory, ayer_cubierto_ayer, published_at=ayer, first_confirmed_at=ayer)
    # Un turno de una cuenta de prueba no suma.
    await _turno_de_cuenta_interna(client, session_factory, TEST_ACCOUNTS[UserRole.EMPLOYER][0])

    # Postulaciones: 2 hoy, 1 de ayer (no suma).
    await _apply(client, w1, hoy_b)
    await _apply(client, w2, hoy_b)
    w3 = await _worker(client, session_factory, "hn_w3@test.com")
    await _apply(client, w3, hoy_a)
    await _set_application_age(session_factory, "hn_w3@test.com", inicio - timedelta(minutes=5))

    # Sin confirmar (total vigente, de cualquier día). Se confirma w2; la cuenta
    # suspendida, la de prueba y la invitada no cuentan.
    await _user_set(session_factory, "hn_w2@test.com", is_verified=True)
    await _alta(client, "worker", "hn_susp@test.com")
    await _user_set(
        session_factory,
        "hn_susp@test.com",
        status=UserStatus.SUSPENDED.value,
        created_at=inicio - timedelta(days=3),
    )

    resp = await client.get("/api/v1/admin/today-numbers", headers=admin)

    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "signups_workers": 3,  # w1, w2, w3
        "signups_companies": 1,  # bar
        "shifts_published": 2,  # hoy_a y hoy_b (los de ayer y el de prueba, no)
        "shifts_covered": 2,  # hoy_a y el de ayer confirmado hoy
        "applications": 2,  # w1 y w2; la de w3 es de anoche
        "unconfirmed_accounts": 4,  # w1, w3, bar y «anoche» (w2 confirmó; la suspendida no)
    }


async def test_hoy_en_numeros_no_pisa_lo_urgente(client, session_factory):
    """`/admin/today` sigue igual: los números nuevos van aparte."""
    admin = await _admin(client, session_factory, "hn_urg@test.com")
    body = (await client.get("/api/v1/admin/today", headers=admin)).json()
    assert set(body) == {"urgent_uncovered", "no_shows_today", "open_problems", "arrival_reviews"}
