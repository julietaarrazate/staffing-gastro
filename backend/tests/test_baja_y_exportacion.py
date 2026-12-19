"""«Descargar mis datos» y «Eliminar mi cuenta» (2026-12-19; ley 25.326,
derechos de acceso y de supresión).

1. Exportar: trae lo de la cuenta, nada de terceros más allá del nombre que
   ya se ve en la app, y ningún secreto. Tres por día. Cuenta compartida 403.
2. Baja, lo que la frena: turno en curso (quien trabaja), turnos publicados
   o en curso (comercio), admin, suspendida, compartida, confirmación mal.
3. Baja, lo que deja: no se puede entrar ni renovar, el email queda libre,
   lo suyo se borra, y la otra persona sigue viendo su turno, su reseña y
   su chat a nombre de «Cuenta eliminada».
"""

import json
import logging
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select, update

from app.core.config import settings
from app.core.rate_limit import reset_all_rate_limiters
from app.main import app
from app.modules.application.infrastructure.models import ShiftApplicationModel
from app.modules.chat.infrastructure.models import ChatMessageModel
from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.favorite.infrastructure.models import FavoriteModel
from app.modules.identity.application.account_data import (
    BLOCKED_SUSPENDED,
    AccountDeletionService,
)
from app.modules.identity.domain.entities import User
from app.modules.identity.domain.exceptions import AccountDeletionBlockedError
from app.modules.identity.domain.value_objects import (
    NO_PASSWORD_HASH,
    UserRole,
    UserStatus,
)
from app.modules.identity.infrastructure.models import (
    EmailVerificationTokenModel,
    RefreshSessionModel,
    TermsAcceptanceModel,
    UserModel,
)
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.domain.email_sender import EmailPriority
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from app.modules.notification.infrastructure.models import (
    NotificationModel,
    PushSubscriptionModel,
)
from app.modules.review.infrastructure.models import ReviewModel
from app.modules.saved_shift.infrastructure.models import SavedShiftModel
from app.modules.shift.domain.baja import (
    COMPANY_HAS_ACTIVE_SHIFTS,
    COMPANY_HAS_UNPAID_SHIFTS,
    WORKER_HAS_ACTIVE_SHIFTS,
)
from app.modules.shift.infrastructure.models import ShiftModel
from app.modules.verification.infrastructure.models import (
    EvidenceFileDeletionModel,
    IdentityClaimModel,
    IdentityEvidenceModel,
)
from app.modules.worker.infrastructure.models import WorkerProfileModel
from tests.conftest import (
    APP_MARK,
    DEFAULT_PASSWORD,
    TEST_GUEST_PIN,
    access_token_of,
    login,
    make_admin,
    new_client,
    refresh_with_cookie,
    register_user,
)
from tests.test_cuentas_suspendidas import (
    _apply,
    _assigned,
    _checked_in,
    _confirmed,
    _draft,
    _employer,
    _published,
    _worker,
)

pytestmark = pytest.mark.asyncio

API = "/api/v1"
EXPORT = f"{API}/auth/me/export"
DELETE = f"{API}/auth/me/delete"
ELIMINADA = "Cuenta eliminada"

WORKER_EMAIL = "baja_juan@staffya.com"
EMPLOYER_EMAIL = "baja_bar@staffya.com"
WORKER_NAME = "Juan Mozo"
OWNER_NAME = "Dueña Bar"
MENSAJE_DE_JUAN = "Llego en diez, estoy en la esquina"
MENSAJE_DEL_BAR = "Dale, tocá el timbre del costado"
RESENA_DE_JUAN = "Pagaron en el día, muy buen trato"
RESENA_DEL_BAR = "Puntual y prolijo, vuelve cuando quiera"


@pytest.fixture
def correo():
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_email_sender, None)


# --- Helpers ----------------------------------------------------------------


def _file() -> dict:
    return {
        "public_id": f"oido/identidad/{uuid4().hex}",
        "resource_type": "image",
        "format": "jpg",
        "type": "authenticated",
    }


async def _count(session_factory, model, *conditions) -> int:
    async with session_factory() as session:
        stmt = select(func.count()).select_from(model).where(*conditions)
        return int((await session.execute(stmt)).scalar_one())


async def _user_row(session_factory, user_id: str) -> UserModel:
    async with session_factory() as session:
        return (
            await session.execute(select(UserModel).where(UserModel.id == UUID(user_id)))
        ).scalar_one()


async def _me(client: AsyncClient, headers: dict) -> str:
    return (await client.get(f"{API}/auth/me", headers=headers)).json()["id"]


async def _delete(client: AsyncClient, headers: dict, **body):
    return await client.post(DELETE, headers=headers, json=body)


async def _historia(client: AsyncClient, session_factory) -> dict:
    """Un turno trabajado de punta a punta entre un comercio y una persona,
    con chat y reseñas de los dos lados."""
    employer = await _employer(client, EMPLOYER_EMAIL)
    worker, worker_profile_id = await _worker(client, WORKER_EMAIL, WORKER_NAME)
    shift_id = await _checked_in(client, employer, worker, worker_profile_id)
    for headers, body in ((worker, MENSAJE_DE_JUAN), (employer, MENSAJE_DEL_BAR)):
        sent = await client.post(
            f"{API}/chats/{shift_id}/messages", headers=headers, json={"body": body}
        )
        assert sent.status_code == 201, sent.text
    # La salida no se marca antes de la hora de inicio: el turno ya empezó.
    async with session_factory() as session:
        await session.execute(
            update(ShiftModel)
            .where(ShiftModel.id == UUID(shift_id))
            .values(start_at=datetime.now(timezone.utc) - timedelta(hours=1))
        )
        await session.commit()
    out = await client.post(
        f"{API}/shifts/{shift_id}/check-out",
        headers=worker,
        json={"latitude": -34.59, "longitude": -58.44},
    )
    assert out.status_code == 200, out.text
    finished = await client.post(f"{API}/shifts/{shift_id}/finish", headers=employer)
    assert finished.status_code == 200, finished.text
    for headers, comment in ((worker, RESENA_DE_JUAN), (employer, RESENA_DEL_BAR)):
        review = await client.post(
            f"{API}/reviews/shifts/{shift_id}",
            headers=headers,
            json={"rating": 5, "comment": comment},
        )
        assert review.status_code == 201, review.text
    company_id = (await client.get(f"{API}/companies/me/profile", headers=employer)).json()["id"]
    return {
        "employer": employer,
        "worker": worker,
        "worker_profile_id": worker_profile_id,
        "company_id": company_id,
        "shift_id": shift_id,
    }


# --- 1. Exportar ------------------------------------------------------------


async def test_exportar_baja_un_archivo_con_lo_de_la_cuenta(client: AsyncClient, session_factory):
    h = await _historia(client, session_factory)

    resp = await client.get(EXPORT, headers=h["worker"])

    assert resp.status_code == 200, resp.text
    assert resp.headers["content-disposition"].startswith(
        'attachment; filename="oido-mis-datos-'
    )
    assert resp.headers["content-type"].startswith("application/json")
    assert resp.headers["cache-control"] == "no-store"
    datos = resp.json()
    assert datos["version"] == 1
    assert datos["generado_el"]
    assert datos["cuenta"]["email"] == WORKER_EMAIL
    assert datos["cuenta"]["nombre"] == WORKER_NAME
    assert datos["cuenta"]["rol"] == "trabajador"
    assert datos["cuenta"]["terminos_aceptados"][0]["version"]
    assert datos["perfil_de_trabajo"]["puestos"] == ["mozo"]
    [turno] = datos["turnos_tomados"]
    assert turno["id"] == h["shift_id"]
    assert turno["comercio"] == "Bar Palermo"
    assert [m["texto"] for m in datos["mensajes_que_mandaste"]] == [MENSAJE_DE_JUAN]
    assert datos["mensajes_que_mandaste"][0]["para"] == "Bar Palermo"
    assert [r["comentario"] for r in datos["resenas_que_dejaste"]] == [RESENA_DE_JUAN]
    assert [r["comentario"] for r in datos["resenas_que_recibiste"]] == [RESENA_DEL_BAR]
    assert datos["resenas_que_recibiste"][0]["de"] == "Bar Palermo"


async def test_exportar_del_comercio_trae_sus_turnos_y_el_nombre_de_quien_los_tomo(
    client: AsyncClient, session_factory
):
    h = await _historia(client, session_factory)
    await _draft(client, h["employer"])

    datos = (await client.get(EXPORT, headers=h["employer"])).json()

    assert datos["cuenta"]["rol"] == "comercio"
    assert datos["perfil_del_comercio"]["nombre"] == "Bar Palermo"
    assert len(datos["turnos_publicados"]) == 2
    trabajado = next(t for t in datos["turnos_publicados"] if t["id"] == h["shift_id"])
    assert trabajado["persona_asignada"] == WORKER_NAME
    assert [m["texto"] for m in datos["mensajes_que_mandaste"]] == [MENSAJE_DEL_BAR]
    assert datos["mensajes_que_mandaste"][0]["para"] == WORKER_NAME


async def test_exportar_no_trae_datos_de_terceros_ni_secretos(
    client: AsyncClient, session_factory
):
    """Lo que NO puede aparecer en el archivo de quien trabaja: su hash, el
    email y el nombre de la titular del comercio, lo que escribió el
    comercio en el chat, las referencias a las imágenes de su documento, ni
    las claves de su dispositivo."""
    h = await _historia(client, session_factory)
    files = {"dni_frente": _file(), "dni_dorso": _file(), "selfie": _file()}
    sent = await client.post(f"{API}/identity/me/document", headers=h["worker"], json=files)
    assert sent.status_code == 200, sent.text
    subscribed = await client.post(
        f"{API}/push/subscribe",
        headers=h["worker"],
        json={
            "endpoint": "https://fcm.googleapis.com/fcm/send/el-celular-de-juan",
            "keys": {"p256dh": "clave-p256dh-de-juan", "auth": "clave-auth-de-juan"},
        },
    )
    assert subscribed.status_code in (200, 201, 204), subscribed.text
    ticket = await client.post(
        f"{API}/support/tickets",
        headers=h["worker"],
        json={"category": "general", "subject": "Una consulta", "body": "Hola, necesito ayuda"},
    )
    assert ticket.status_code == 201, ticket.text
    worker_row = await _user_row(session_factory, await _me(client, h["worker"]))

    resp = await client.get(EXPORT, headers=h["worker"])
    texto = resp.text
    datos = resp.json()

    # Sus propios secretos.
    assert worker_row.hashed_password not in texto
    assert "hashed_password" not in texto and "$2b$" not in texto
    assert "clave-p256dh-de-juan" not in texto and "clave-auth-de-juan" not in texto
    assert "el-celular-de-juan" not in texto
    assert len(datos["dispositivos_con_avisos_activados"]) == 1
    # Las imágenes del documento: ni la referencia ni un link.
    for file in files.values():
        assert file["public_id"] not in texto
    assert "cloudinary" not in texto
    assert datos["verificacion_de_identidad"][0]["estado"]
    # De la otra persona, sólo el nombre del local.
    assert EMPLOYER_EMAIL not in texto
    assert OWNER_NAME not in texto
    assert MENSAJE_DEL_BAR not in texto
    assert "@" not in texto.replace(WORKER_EMAIL, "")
    # Lo suyo sí.
    assert datos["soporte"][0]["mensajes"][0] == {
        "de": "vos",
        "texto": "Hola, necesito ayuda",
        "fecha": datos["soporte"][0]["mensajes"][0]["fecha"],
    }


async def test_exportar_tres_por_dia_por_cuenta(client: AsyncClient, session_factory, monkeypatch):
    h = await _historia(client, session_factory)
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    reset_all_rate_limiters()
    try:
        for _ in range(3):
            assert (await client.get(EXPORT, headers=h["worker"])).status_code == 200
        cuarta = await client.get(EXPORT, headers=h["worker"])
        assert cuarta.status_code == 429
        assert "Retry-After" in cuarta.headers
        # El tope es por cuenta: la del comercio sigue pudiendo.
        assert (await client.get(EXPORT, headers=h["employer"])).status_code == 200
    finally:
        reset_all_rate_limiters()


async def test_exportar_pide_sesion(client: AsyncClient):
    assert (await client.get(EXPORT)).status_code == 401


async def test_la_cuenta_invitada_no_exporta_ni_se_elimina(client: AsyncClient):
    guest = await client.post(
        f"{API}/auth/guest", json={"pin": TEST_GUEST_PIN, "role": "worker"}
    )
    assert guest.status_code == 200, guest.text
    headers = {"Authorization": f"Bearer {access_token_of(guest)}"}

    assert (await client.get(EXPORT, headers=headers)).status_code == 403
    assert (await client.get(DELETE, headers=headers)).status_code == 403
    borrar = await _delete(client, headers, confirmacion="ELIMINAR")
    assert borrar.status_code == 403
    assert (await client.get(f"{API}/auth/me", headers=headers)).status_code == 200


async def test_ver_como_no_exporta_ni_elimina(client: AsyncClient, session_factory):
    admin = await make_admin(client, session_factory, "baja_admin_vc@staffya.com")
    await register_user(client, email="baja_mirada@staffya.com", role="worker")
    tokens = await login(client, "baja_mirada@staffya.com")
    target = {"Authorization": f"Bearer {tokens['access_token']}"}
    user_id = await _me(client, target)
    impersonated = await client.post(f"{API}/admin/users/{user_id}/impersonate", headers=admin)
    assert impersonated.status_code == 200, impersonated.text
    como = {"Authorization": f"Bearer {impersonated.json()['access_token']}"}
    assert (await client.get(f"{API}/auth/me", headers=como)).status_code == 200

    assert (await client.get(EXPORT, headers=como)).status_code == 403
    assert (await _delete(client, como, password=DEFAULT_PASSWORD)).status_code == 403
    assert (await client.get(f"{API}/auth/me", headers=target)).status_code == 200


# --- 2. Baja: lo que la frena -------------------------------------------------


async def test_antes_de_eliminar_dice_como_se_confirma_y_si_algo_lo_impide(
    client: AsyncClient,
):
    employer = await _employer(client, "baja_chk_bar@staffya.com")
    worker, profile_id = await _worker(client, "baja_chk_w@staffya.com", "Ana")

    libre = await client.get(DELETE, headers=worker)
    assert libre.status_code == 200
    assert libre.json() == {"confirmacion": "contrasena", "impedimento": None}

    await _assigned(client, employer, profile_id)
    frenada = (await client.get(DELETE, headers=worker)).json()
    assert frenada == {"confirmacion": "contrasena", "impedimento": WORKER_HAS_ACTIVE_SHIFTS}
    assert (await client.get(DELETE, headers=employer)).json()[
        "impedimento"
    ] == COMPANY_HAS_ACTIVE_SHIFTS


@pytest.mark.parametrize("hasta", ["asignado", "confirmado", "check_in"])
async def test_quien_trabaja_no_se_elimina_con_un_turno_sin_terminar(
    client: AsyncClient, hasta: str
):
    employer = await _employer(client, f"baja_w1_bar_{hasta}@staffya.com")
    worker, profile_id = await _worker(client, f"baja_w1_{hasta}@staffya.com", "Ana")
    if hasta == "asignado":
        await _assigned(client, employer, profile_id)
    elif hasta == "confirmado":
        await _confirmed(client, employer, worker, profile_id)
    else:
        await _checked_in(client, employer, worker, profile_id)

    resp = await _delete(client, worker, password=DEFAULT_PASSWORD)

    assert resp.status_code == 409
    assert resp.json() == {"detail": WORKER_HAS_ACTIVE_SHIFTS}
    assert (await client.get(f"{API}/auth/me", headers=worker)).status_code == 200


async def test_quien_trabaja_se_elimina_con_una_postulacion_pendiente(
    client: AsyncClient, session_factory
):
    """Postularse no compromete a nadie: no frena, y la postulación se va."""
    employer = await _employer(client, "baja_w2_bar@staffya.com")
    worker, _ = await _worker(client, "baja_w2@staffya.com", "Ana")
    shift_id = await _published(client, employer)
    await _apply(client, shift_id, worker)

    assert (await _delete(client, worker, password=DEFAULT_PASSWORD)).status_code == 204

    assert await _count(session_factory, ShiftApplicationModel) == 0
    candidatos = await client.get(f"{API}/applications/shifts/{shift_id}", headers=employer)
    assert candidatos.status_code == 200
    assert candidatos.json() == []


@pytest.mark.parametrize("hasta", ["publicado", "asignado", "check_in"])
async def test_el_comercio_no_se_elimina_con_turnos_publicados_o_en_curso(
    client: AsyncClient, hasta: str
):
    employer = await _employer(client, f"baja_c1_bar_{hasta}@staffya.com")
    worker, profile_id = await _worker(client, f"baja_c1_{hasta}@staffya.com", "Ana")
    if hasta == "publicado":
        await _published(client, employer)
    elif hasta == "asignado":
        await _assigned(client, employer, profile_id)
    else:
        await _checked_in(client, employer, worker, profile_id)

    resp = await _delete(client, employer, password=DEFAULT_PASSWORD)

    assert resp.status_code == 409
    assert resp.json() == {"detail": COMPANY_HAS_ACTIVE_SHIFTS}
    assert (await client.get(f"{API}/auth/me", headers=employer)).status_code == 200


async def test_el_comercio_se_elimina_con_borradores_y_cancelados_y_se_borran(
    client: AsyncClient, session_factory
):
    employer = await _employer(client, "baja_c2_bar@staffya.com")
    await _draft(client, employer)
    cancelado = await _published(client, employer)
    assert (
        await client.post(f"{API}/shifts/{cancelado}/cancel", headers=employer)
    ).status_code == 200

    assert (await _delete(client, employer, password=DEFAULT_PASSWORD)).status_code == 204

    # Nadie pasó por esos turnos: no son historia de nadie más.
    assert await _count(session_factory, ShiftModel) == 0


async def test_el_comercio_no_se_elimina_con_un_turno_trabajado_sin_pagar(
    client: AsyncClient, session_factory
):
    h = await _historia(client, session_factory)

    assert (await client.get(DELETE, headers=h["employer"])).json()[
        "impedimento"
    ] == COMPANY_HAS_UNPAID_SHIFTS
    resp = await _delete(client, h["employer"], password=DEFAULT_PASSWORD)
    assert resp.status_code == 409
    assert resp.json() == {"detail": COMPANY_HAS_UNPAID_SHIFTS}
    assert (await client.get(f"{API}/auth/me", headers=h["employer"])).status_code == 200

    paid = await client.post(f"{API}/shifts/{h['shift_id']}/mark-paid", headers=h["employer"])
    assert paid.status_code == 200, paid.text

    assert (await client.get(DELETE, headers=h["employer"])).json()["impedimento"] is None
    assert (await _delete(client, h["employer"], password=DEFAULT_PASSWORD)).status_code == 204


async def test_el_comercio_no_se_elimina_con_un_aviso_de_no_cobre_sin_resolver(
    client: AsyncClient, session_factory
):
    h = await _historia(client, session_factory)
    async with session_factory() as session:
        await session.execute(
            update(ShiftModel)
            .where(ShiftModel.id == UUID(h["shift_id"]))
            .values(
                status="pagado",
                paid_at=None,
                worker_reported_unpaid_at=datetime.now(timezone.utc),
            )
        )
        await session.commit()

    resp = await _delete(client, h["employer"], password=DEFAULT_PASSWORD)

    assert resp.status_code == 409
    assert resp.json() == {"detail": COMPANY_HAS_UNPAID_SHIFTS}


async def test_quien_trabaja_se_elimina_aunque_no_le_hayan_pagado(
    client: AsyncClient, session_factory
):
    """A quien trabajó le deben, no debe: la deuda no lo frena."""
    h = await _historia(client, session_factory)

    assert (await client.get(DELETE, headers=h["worker"])).json()["impedimento"] is None
    assert (await _delete(client, h["worker"], password=DEFAULT_PASSWORD)).status_code == 204


async def test_una_admin_no_se_elimina(client: AsyncClient, session_factory):
    admin = await make_admin(client, session_factory, "baja_admin@staffya.com")

    resp = await _delete(client, admin, password=DEFAULT_PASSWORD)

    assert resp.status_code == 409
    assert "administración" in resp.json()["detail"]
    assert (await client.get(f"{API}/auth/me", headers=admin)).status_code == 200


async def test_una_cuenta_suspendida_no_se_elimina(client: AsyncClient, session_factory):
    """Una baja no sirve para esquivar una suspensión. Por la API ni llega:
    la sesión de una cuenta suspendida no vale. El caso de uso lo dice igual,
    con el mensaje de escribir a soporte."""
    admin = await make_admin(client, session_factory, "baja_admin_s@staffya.com")
    await register_user(client, email="baja_susp@staffya.com", role="worker")
    tokens = await login(client, "baja_susp@staffya.com")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}
    user_id = await _me(client, headers)
    suspended = await client.post(f"{API}/admin/users/{user_id}/suspend", headers=admin)
    assert suspended.status_code == 200, suspended.text

    assert (await _delete(client, headers, password=DEFAULT_PASSWORD)).status_code == 401
    row = await _user_row(session_factory, user_id)
    assert row.status == UserStatus.SUSPENDED.value
    assert row.email == "baja_susp@staffya.com"

    service = AccountDeletionService(
        closer=None,  # type: ignore[arg-type]
        blockers=None,  # type: ignore[arg-type]
        erasers=[],
        passwords=None,  # type: ignore[arg-type]
        email_sender=FakeEmailSender(),
        shared_emails=frozenset(),
    )
    suspendida = User(
        email="baja_susp@staffya.com",
        hashed_password="x",
        role=UserRole.WORKER,
        full_name="Ana",
        status=UserStatus.SUSPENDED,
    )
    with pytest.raises(AccountDeletionBlockedError) as exc:
        await service.delete(suspendida, password=DEFAULT_PASSWORD, confirmation=None)
    assert exc.value.message == BLOCKED_SUSPENDED
    assert "hola@oido.com.ar" in BLOCKED_SUSPENDED


async def test_con_la_contrasena_mal_no_se_elimina(client: AsyncClient, session_factory):
    worker, _ = await _worker(client, "baja_pw@staffya.com", "Ana")

    for body in ({"password": "no-es-la-clave"}, {}, {"confirmacion": "ELIMINAR"}):
        resp = await _delete(client, worker, **body)
        assert resp.status_code == 400, body
        assert resp.json() == {"detail": "La contraseña no es correcta."}

    assert (await client.get(f"{API}/auth/me", headers=worker)).status_code == 200
    assert await _count(session_factory, WorkerProfileModel, WorkerProfileModel.city == "Palermo") == 1


async def test_sin_contrasena_se_confirma_escribiendo_eliminar(
    client: AsyncClient, session_factory
):
    """Una cuenta creada con Google no tiene contraseña que pedirle."""
    worker, _ = await _worker(client, "baja_google@staffya.com", "Ana")
    user_id = await _me(client, worker)
    async with session_factory() as session:
        row = await session.get(UserModel, UUID(user_id))
        row.hashed_password = NO_PASSWORD_HASH
        await session.commit()

    assert (await client.get(DELETE, headers=worker)).json()["confirmacion"] == "palabra"
    mal = await _delete(client, worker, confirmacion="borrar", password=DEFAULT_PASSWORD)
    assert mal.status_code == 400
    assert mal.json() == {"detail": "Para confirmar, escribí ELIMINAR."}

    assert (await _delete(client, worker, confirmacion="ELIMINAR")).status_code == 204
    assert (await _user_row(session_factory, user_id)).status == UserStatus.DELETED.value


# --- 3. Baja: lo que deja ------------------------------------------------------


async def test_despues_de_la_baja_no_se_puede_entrar_ni_renovar_la_sesion(
    client: AsyncClient, session_factory, correo
):
    await register_user(client, email="baja_sesion@staffya.com", role="worker")
    otro = new_client()
    async with otro:
        # Otro dispositivo con su propia sesión abierta.
        en_otro = await otro.post(
            f"{API}/auth/login",
            json={"email": "baja_sesion@staffya.com", "password": DEFAULT_PASSWORD},
        )
        otro_access = access_token_of(en_otro)
        otro_refresh = otro.cookies.get("staffya_refresh")
    tokens = await login(client, "baja_sesion@staffya.com")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}
    refresh_cookie = client.cookies.get("staffya_refresh")

    resp = await _delete(client, headers, password=DEFAULT_PASSWORD)

    assert resp.status_code == 204
    # La respuesta borra las cookies de la sesión.
    borradas = [c for c in resp.headers.get_list("set-cookie") if 'staffya_' in c]
    assert len(borradas) >= 2
    # El token de acceso deja de servir en el acto, en éste y en el otro.
    assert (await client.get(f"{API}/auth/me", headers=headers)).status_code == 401
    assert (
        await client.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {otro_access}"})
    ).status_code == 401
    # Renovar tampoco, y no dice «suspendida»: la cuenta ya no existe.
    for cookie in (refresh_cookie, otro_refresh):
        renovado = await refresh_with_cookie(cookie)
        assert renovado.status_code == 401, renovado.text
        assert renovado.json() == {"detail": "Refresh token inválido"}
    # Entrar con el mail y la contraseña de antes: como una cuenta que no existe.
    client.cookies.clear()
    entrar = await client.post(
        f"{API}/auth/login",
        json={"email": "baja_sesion@staffya.com", "password": DEFAULT_PASSWORD},
    )
    assert entrar.status_code == 401
    assert entrar.json() == {"detail": "Credenciales inválidas"}
    assert await _count(
        session_factory, RefreshSessionModel, RefreshSessionModel.revoked_at.is_(None)
    ) == 0


async def test_la_fila_queda_anonimizada_y_el_email_libre(
    client: AsyncClient, session_factory, correo
):
    worker, _ = await _worker(client, "baja_fila@staffya.com", "Ana Real")
    user_id = await _me(client, worker)
    antes = await _user_row(session_factory, user_id)

    assert (await _delete(client, worker, password=DEFAULT_PASSWORD)).status_code == 204

    row = await _user_row(session_factory, user_id)
    assert row.email == f"baja-{user_id}@eliminada.invalid"
    assert row.full_name == ELIMINADA
    assert row.status == UserStatus.DELETED.value
    assert row.hashed_password == NO_PASSWORD_HASH
    assert row.birth_date is None
    assert row.signup_origin is None
    assert row.is_verified is False
    assert row.confirmation_sent_at is None
    assert row.session_generation == antes.session_generation + 1
    assert await _count(session_factory, EmailVerificationTokenModel) == 0
    # La constancia de que aceptó los términos queda, atada a la fila vacía.
    assert await _count(session_factory, TermsAcceptanceModel) == 1

    # El email original queda libre: se puede crear una cuenta nueva con él.
    client.cookies.clear()
    alta = await register_user(client, email="baja_fila@staffya.com", full_name="Ana Otra")
    assert alta.status_code in (200, 201), alta.text
    nueva = await login(client, "baja_fila@staffya.com")
    assert nueva["user"]["id"] != user_id
    assert nueva["user"]["full_name"] == "Ana Otra"
    # Y la cuenta nueva arranca vacía: no hereda el perfil de la anterior.
    sin_perfil = await client.get(
        f"{API}/workers/me/profile",
        headers={"Authorization": f"Bearer {nueva['access_token']}"},
    )
    assert sin_perfil.status_code == 404


async def test_se_manda_un_mail_a_la_direccion_original_sin_datos(
    client: AsyncClient, correo
):
    worker, _ = await _worker(client, "baja_mail@staffya.com", "Ana Real")
    correo.sent.clear()

    assert (await _delete(client, worker, password=DEFAULT_PASSWORD)).status_code == 204

    [mail] = correo.sent
    assert mail.to == "baja_mail@staffya.com"
    assert mail.subject == "Tu cuenta de Oído fue eliminada"
    assert mail.priority == EmailPriority.IMPORTANTE
    assert "Ana Real" not in mail.html
    assert "baja_mail@staffya.com" not in mail.html
    assert "hola@oido.com.ar" in mail.html


async def test_la_baja_se_registra_solo_con_el_id(client: AsyncClient):
    worker, _ = await _worker(client, "baja_log@staffya.com", "Ana Real")
    user_id = await _me(client, worker)

    records: list[logging.LogRecord] = []

    class _Guarda(logging.Handler):
        def emit(self, record: logging.LogRecord) -> None:
            records.append(record)

    logger = logging.getLogger("app.modules.identity.application.account_data")
    handler, nivel = _Guarda(), logger.level
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    try:
        assert (await _delete(client, worker, password=DEFAULT_PASSWORD)).status_code == 204
    finally:
        logger.removeHandler(handler)
        logger.setLevel(nivel)

    [record] = [r for r in records if r.getMessage() == "account.deleted"]
    assert record.user_id == user_id
    volcado = json.dumps({k: str(v) for k, v in record.__dict__.items()})
    assert "baja_log@staffya.com" not in volcado
    assert "Ana Real" not in volcado


async def test_al_eliminarse_quien_trabaja_se_borra_lo_suyo(
    client: AsyncClient, session_factory, evidence_storage
):
    h = await _historia(client, session_factory)
    user_id = await _me(client, h["worker"])
    files = {"dni_frente": _file(), "dni_dorso": _file(), "selfie": _file()}
    assert (
        await client.post(f"{API}/identity/me/document", headers=h["worker"], json=files)
    ).status_code == 200
    assert (
        await client.post(
            f"{API}/push/subscribe",
            headers=h["worker"],
            json={
                "endpoint": "https://fcm.googleapis.com/fcm/send/el-celular-de-juan",
                "keys": {"p256dh": "p", "auth": "a"},
            },
        )
    ).status_code in (200, 201, 204)
    otro_bar = await _employer(client, "baja_otro_bar@staffya.com")
    abierto = await _published(client, otro_bar)
    await _apply(client, abierto, h["worker"])
    # Otra postulación, de un turno que tuvo asignado y dejó: ésa es historia
    # del turno del comercio.
    dejado = await _published(client, otro_bar)
    await _apply(client, dejado, h["worker"])
    async with session_factory() as session:
        await session.execute(
            update(ShiftApplicationModel)
            .where(ShiftApplicationModel.shift_id == UUID(dejado))
            .values(status="desasignada", motivo="cancelacion")
        )
        await session.commit()
    assert (
        await client.put(f"{API}/saved-shifts/{abierto}", headers=h["worker"])
    ).status_code in (200, 201)
    assert (
        await client.put(f"{API}/favorites/{h['worker_profile_id']}", headers=h["employer"])
    ).status_code in (200, 201)
    assert await _count(session_factory, NotificationModel, NotificationModel.user_id == UUID(user_id)) > 0

    assert (await _delete(client, h["worker"], password=DEFAULT_PASSWORD)).status_code == 204

    uid = UUID(user_id)
    assert await _count(session_factory, PushSubscriptionModel) == 0
    assert await _count(session_factory, NotificationModel, NotificationModel.user_id == uid) == 0
    assert await _count(session_factory, SavedShiftModel) == 0
    assert await _count(session_factory, FavoriteModel) == 0
    assert await _count(session_factory, IdentityClaimModel) == 0
    assert await _count(session_factory, IdentityEvidenceModel) == 0
    # Las imágenes del documento quedan en la cola de borrado del ADR-0021.
    async with session_factory() as session:
        en_cola = set(
            (await session.execute(select(EvidenceFileDeletionModel.public_id))).scalars()
        )
    assert {f["public_id"] for f in files.values()} <= en_cola
    # La postulación pendiente se va; la del turno que tuvo asignado, queda.
    async with session_factory() as session:
        quedan = (await session.execute(select(ShiftApplicationModel.shift_id))).scalars().all()
    assert [str(s) for s in quedan] == [dejado]
    # El perfil queda vacío.
    async with session_factory() as session:
        perfil = (
            await session.execute(
                select(WorkerProfileModel).where(WorkerProfileModel.user_id == uid)
            )
        ).scalar_one()
    assert perfil.city is None and perfil.skills == [] and perfil.photo_url is None
    assert perfil.rating == 0 and perfil.events_completed == 0
    assert perfil.is_available is False
    # Y del turno se va por dónde anduvo (no las horas, que son la asistencia).
    async with session_factory() as session:
        turno = await session.get(ShiftModel, UUID(h["shift_id"]))
    assert turno.check_in_latitude is None and turno.check_out_longitude is None
    assert turno.check_in_at is not None and turno.check_out_at is not None


async def test_el_comercio_sigue_viendo_turno_resena_y_chat_a_nombre_de_cuenta_eliminada(
    client: AsyncClient, session_factory
):
    h = await _historia(client, session_factory)

    assert (await _delete(client, h["worker"], password=DEFAULT_PASSWORD)).status_code == 204

    employer, shift_id = h["employer"], h["shift_id"]
    # El turno pasado, en su panel y en el detalle.
    mios = (await client.get(f"{API}/shifts/me", headers=employer)).json()
    turno = next(s for s in mios if s["id"] == shift_id)
    assert turno["status"] == "finalizado"
    assert turno["worker_name"] == ELIMINADA
    detalle = await client.get(f"{API}/shifts/{shift_id}", headers=employer)
    assert detalle.status_code == 200, detalle.text
    # El chat: la conversación y los dos mensajes siguen ahí.
    chats = (await client.get(f"{API}/chats", headers=employer)).json()
    [chat] = [c for c in chats if c["shift_id"] == shift_id]
    assert WORKER_NAME not in json.dumps(chats)
    assert ELIMINADA in json.dumps(chat)
    mensajes = await client.get(f"{API}/chats/{shift_id}/messages", headers=employer)
    assert mensajes.status_code == 200, mensajes.text
    assert {m["body"] for m in mensajes.json()} == {MENSAJE_DE_JUAN, MENSAJE_DEL_BAR}
    # No se le puede escribir a quien ya no está.
    escribir = await client.post(
        f"{API}/chats/{shift_id}/messages", headers=employer, json={"body": "¿Seguís ahí?"}
    )
    assert escribir.status_code == 404
    # Las reseñas: la que dejó y la que recibió del que se fue.
    del_turno = (await client.get(f"{API}/reviews/shifts/{shift_id}", headers=employer)).json()
    assert {r["comment"] for r in del_turno} == {RESENA_DE_JUAN, RESENA_DEL_BAR}
    recibidas = (await client.get(f"{API}/reviews/received", headers=employer)).json()
    assert [r["comment"] for r in recibidas] == [RESENA_DE_JUAN]
    publicas = (
        await client.get(f"{API}/reviews/companies/{h['company_id']}", headers=employer)
    ).json()
    assert [r["comment"] for r in publicas] == [RESENA_DE_JUAN]
    # Su perfil público ya no existe, ni sus reseñas recibidas.
    perfil = await client.get(f"{API}/workers/{h['worker_profile_id']}", headers=employer)
    assert perfil.status_code == 404
    assert (
        await client.get(f"{API}/reviews/workers/{h['worker_profile_id']}", headers=employer)
    ).json() == []
    assert await _count(session_factory, ChatMessageModel) == 2
    assert await _count(session_factory, ReviewModel) == 2
    # Y en ningún lado quedó su nombre ni su mail.
    for ruta in (f"{API}/shifts/me", f"{API}/chats", f"{API}/shifts/{shift_id}"):
        cuerpo = (await client.get(ruta, headers=employer)).text
        assert WORKER_NAME not in cuerpo and WORKER_EMAIL not in cuerpo, ruta


async def test_quien_trabajo_sigue_viendo_su_turno_resena_y_chat_si_se_elimina_el_comercio(
    client: AsyncClient, session_factory
):
    h = await _historia(client, session_factory)
    await _draft(client, h["employer"])
    # El turno terminado se marca como pagado: nada queda pendiente.
    assert (
        await client.post(f"{API}/shifts/{h['shift_id']}/mark-paid", headers=h["employer"])
    ).status_code == 200

    resp = await _delete(client, h["employer"], password=DEFAULT_PASSWORD)
    assert resp.status_code == 204, resp.text

    worker, shift_id = h["worker"], h["shift_id"]
    mios = (await client.get(f"{API}/shifts/mine", headers=worker)).json()
    [turno] = [s for s in mios if s["id"] == shift_id]
    assert turno["company_name"] == ELIMINADA
    assert turno["address"] is None and turno["title"] is None
    assert turno["position"] == "mozo"
    chats = (await client.get(f"{API}/chats", headers=worker)).json()
    [chat] = [c for c in chats if c["shift_id"] == shift_id]
    assert ELIMINADA in json.dumps(chat) and "Bar Palermo" not in json.dumps(chat)
    mensajes = (await client.get(f"{API}/chats/{shift_id}/messages", headers=worker)).json()
    assert {m["body"] for m in mensajes} == {MENSAJE_DE_JUAN, MENSAJE_DEL_BAR}
    recibidas = (await client.get(f"{API}/reviews/received", headers=worker)).json()
    assert [r["comment"] for r in recibidas] == [RESENA_DEL_BAR]
    # El perfil público del comercio ya no existe.
    perfil = await client.get(f"{API}/companies/{h['company_id']}", headers=worker)
    assert perfil.status_code == 404
    assert (
        await client.get(f"{API}/reviews/companies/{h['company_id']}", headers=worker)
    ).json() == []
    # El borrador se fue; el turno trabajado queda.
    assert await _count(session_factory, ShiftModel) == 1
    async with session_factory() as session:
        comercio = await session.get(CompanyProfileModel, UUID(h["company_id"]))
    assert comercio.name == ELIMINADA
    assert comercio.address is None and comercio.city is None and comercio.logo_url is None
    # Lo que quien trabaja tiene de su historia no perdió nada.
    perfil_propio = (await client.get(f"{API}/workers/me/profile", headers=worker)).json()
    assert perfil_propio["events_completed"] == 1


async def test_la_admin_no_puede_reactivar_ni_mirar_una_cuenta_eliminada(
    client: AsyncClient, session_factory
):
    admin = await make_admin(client, session_factory, "baja_admin_r@staffya.com")
    worker, _ = await _worker(client, "baja_reactivar@staffya.com", "Ana")
    user_id = await _me(client, worker)
    assert (await _delete(client, worker, password=DEFAULT_PASSWORD)).status_code == 204

    for accion in ("activate", "suspend", "impersonate"):
        resp = await client.post(f"{API}/admin/users/{user_id}/{accion}", headers=admin)
        assert resp.status_code == 404, (accion, resp.text)

    assert (await _user_row(session_factory, user_id)).status == UserStatus.DELETED.value


async def test_si_algo_falla_en_el_medio_no_queda_nada_a_medias(
    client: AsyncClient, session_factory, monkeypatch
):
    """Una sola transacción: si un paso del borrado falla, la cuenta queda
    entera y puede seguir entrando."""
    from app.modules.worker.infrastructure import account_data as worker_account_data

    h = await _historia(client, session_factory)
    user_id = await _me(client, h["worker"])

    async def _falla(self, user):
        raise RuntimeError("se cayó la base")

    monkeypatch.setattr(worker_account_data.WorkerAccountData, "erase", _falla)
    with pytest.raises(RuntimeError):
        await _delete(client, h["worker"], password=DEFAULT_PASSWORD)

    row = await _user_row(session_factory, user_id)
    assert row.email == WORKER_EMAIL and row.status == UserStatus.ACTIVE.value
    assert row.full_name == WORKER_NAME
    assert await _count(session_factory, NotificationModel, NotificationModel.user_id == UUID(user_id)) > 0
    assert (await client.get(f"{API}/auth/me", headers=h["worker"])).status_code == 200


async def test_eliminar_se_puede_sin_aceptar_los_terminos_nuevos(
    client: AsyncClient, session_factory
):
    """Quien no acepta el texto nuevo tiene que poder llevarse lo suyo e irse."""
    from app.modules.identity.application import services as identity_services

    worker, _ = await _worker(client, "baja_terminos@staffya.com", "Ana")
    async with session_factory() as session:
        await session.execute(update(TermsAcceptanceModel).values(version="2026-01-01-1"))
        await session.commit()
    identity_services._TERMS_ACCEPTED.clear()
    frenado = await client.get(f"{API}/workers/me/profile", headers=worker)
    assert frenado.status_code == 403

    assert (await client.get(EXPORT, headers=worker)).status_code == 200
    assert (await client.get(DELETE, headers=worker)).status_code == 200
    assert (await _delete(client, worker, password=DEFAULT_PASSWORD)).status_code == 204
