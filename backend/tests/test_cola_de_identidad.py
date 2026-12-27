"""La cola de identidad aguanta un pico de altas (revisión previa a la beta,
2026-12-16): se pagina, se filtra, pone primero a quien ya se postuló, le
avisa a la admin una vez por día, y el nombre con el que se aprobó una
identidad no lo cambia la persona sola.
"""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select

from app.core.config import settings
from app.core.tz import ARG_TZ
from app.modules.identity.infrastructure.models import UserModel
from app.modules.notification.domain.email_sender import EmailPriority
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from app.modules.notification.infrastructure.models import DailyNoticeModel
from app.modules.verification.domain.value_objects import ClaimStatus, ClaimType
from app.modules.verification.infrastructure import queue_digest
from app.modules.verification.infrastructure.models import IdentityClaimModel
from tests.conftest import auth_headers, make_admin
from tests.test_verificacion_obligatoria import _turno_y_persona
from tests.test_verification import _constancia_payload, _doc_payload

PENDING = "/api/v1/identity/claims/pending"


async def _persona_pendiente(client, email: str) -> dict:
    headers = await auth_headers(client, "worker", email)
    enviado = await client.post(
        "/api/v1/identity/me/document", headers=headers, json=_doc_payload()
    )
    assert enviado.status_code == 200
    return headers


async def _comercio_pendiente(client, email: str) -> dict:
    headers = await auth_headers(client, "employer", email)
    await client.post(
        "/api/v1/companies/me/profile", headers=headers, json={"name": "Bar", "city": "Palermo"}
    )
    enviado = await client.post(
        "/api/v1/identity/me/business", headers=headers, json=_constancia_payload()
    )
    assert enviado.status_code == 200, enviado.text
    return headers


# --- Páginas, total y filtro -------------------------------------------------


@pytest.mark.asyncio
async def test_la_cola_se_pagina_y_dice_el_total(client, session_factory):
    admin = await make_admin(client, session_factory, "cola_pag_admin@test.com")
    for i in range(5):
        await _persona_pendiente(client, f"cola_pag_{i}@test.com")

    primera = await client.get(PENDING, headers=admin, params={"limit": 2})
    assert primera.status_code == 200
    assert len(primera.json()) == 2
    assert primera.headers["X-Total-Count"] == "5"

    resto = await client.get(PENDING, headers=admin, params={"limit": 100, "offset": 2})
    assert len(resto.json()) == 3
    ids = {c["claim_id"] for c in primera.json()} | {c["claim_id"] for c in resto.json()}
    assert len(ids) == 5  # sin repetidos ni huecos entre páginas


@pytest.mark.asyncio
async def test_el_limite_tiene_techo(client, session_factory):
    admin = await make_admin(client, session_factory, "cola_techo_admin@test.com")
    assert (await client.get(PENDING, headers=admin, params={"limit": 101})).status_code == 422
    assert (await client.get(PENDING, headers=admin, params={"limit": 0})).status_code == 422
    assert (await client.get(PENDING, headers=admin, params={"offset": -1})).status_code == 422


@pytest.mark.asyncio
async def test_filtro_por_personas_o_comercios(client, session_factory):
    admin = await make_admin(client, session_factory, "cola_filtro_admin@test.com")
    await _persona_pendiente(client, "cola_filtro_p@test.com")
    await _comercio_pendiente(client, "cola_filtro_c@test.com")

    todos = await client.get(PENDING, headers=admin)
    assert todos.headers["X-Total-Count"] == "2"

    personas = await client.get(PENDING, headers=admin, params={"kind": "personas"})
    assert [c["claim_type"] for c in personas.json()] == ["documento_verificado"]
    assert personas.headers["X-Total-Count"] == "1"

    comercios = await client.get(PENDING, headers=admin, params={"kind": "comercios"})
    assert [c["claim_type"] for c in comercios.json()] == ["negocio_verificado"]
    assert comercios.headers["X-Total-Count"] == "1"

    resumen = await client.get(f"{PENDING}/summary", headers=admin, params={"kind": "comercios"})
    assert resumen.json()["total"] == 1


# --- Prioridad: primero quien ya se postuló -----------------------------------


@pytest.mark.asyncio
async def test_quien_ya_se_postulo_va_primero(client, session_factory):
    admin = await make_admin(client, session_factory, "cola_prio_admin@test.com")
    # Llegó antes, pero no se postuló a nada.
    await _persona_pendiente(client, "cola_prio_vieja@test.com")
    # Llegó después y tiene una postulación esperando.
    shift_id, _employer, worker, _perfil = await _turno_y_persona(client, "cola_prio")
    postulacion = await client.post(f"/api/v1/applications/shifts/{shift_id}", headers=worker)
    assert postulacion.status_code in (200, 201), postulacion.text
    enviado = await client.post(
        "/api/v1/identity/me/document", headers=worker, json=_doc_payload()
    )
    assert enviado.status_code == 200

    cola = (await client.get(PENDING, headers=admin)).json()
    assert [c["waiting_application"] for c in cola] == [True, False]

    resumen = await client.get(f"{PENDING}/summary", headers=admin)
    assert resumen.status_code == 200
    body = resumen.json()
    assert body["total"] == 2
    assert body["waiting_application"] == 1
    assert body["oldest_submitted_at"] is not None


@pytest.mark.asyncio
async def test_el_resumen_es_solo_para_admin(client):
    worker = await auth_headers(client, "worker", "cola_resumen_w@test.com")
    assert (await client.get(f"{PENDING}/summary", headers=worker)).status_code == 403
    assert (await client.get(f"{PENDING}/summary")).status_code == 401


# --- Nombre verificado fijo ----------------------------------------------------


async def _aprobar(client, admin) -> str:
    cola = (await client.get(PENDING, headers=admin)).json()
    claim_id = cola[0]["claim_id"]
    aprobado = await client.post(f"/api/v1/identity/claims/{claim_id}/approve", headers=admin)
    assert aprobado.status_code == 200
    return claim_id


@pytest.mark.asyncio
async def test_con_identidad_verificada_el_nombre_no_se_cambia_solo(client, session_factory):
    admin = await make_admin(client, session_factory, "nombre_fijo_admin@test.com")
    worker = await _persona_pendiente(client, "nombre_fijo@test.com")
    antes = (await client.get("/api/v1/auth/me", headers=worker)).json()["full_name"]

    # Mientras la admin revisa, tampoco: aprobaría un nombre que no vio.
    en_revision = await client.patch(
        "/api/v1/auth/me", headers=worker, json={"full_name": "Otra Persona"}
    )
    assert en_revision.status_code == 409
    assert "revisando" in en_revision.json()["detail"]

    claim_id = await _aprobar(client, admin)
    async with session_factory() as session:
        claim = await session.get(IdentityClaimModel, UUID(claim_id))
        assert claim.verified_name == antes

    bloqueado = await client.patch(
        "/api/v1/auth/me", headers=worker, json={"full_name": "Otra Persona"}
    )
    assert bloqueado.status_code == 409
    assert "verificada" in bloqueado.json()["detail"]
    assert (await client.get("/api/v1/auth/me", headers=worker)).json()["full_name"] == antes

    # Mandar el mismo nombre no es un cambio: no rompe el guardado del perfil.
    igual = await client.patch("/api/v1/auth/me", headers=worker, json={"full_name": f" {antes} "})
    assert igual.status_code == 200


@pytest.mark.asyncio
async def test_tras_un_rechazo_el_nombre_se_puede_corregir(client, session_factory):
    admin = await make_admin(client, session_factory, "nombre_rechazo_admin@test.com")
    worker = await _persona_pendiente(client, "nombre_rechazo@test.com")
    [en_cola] = (await client.get(PENDING, headers=admin)).json()
    rechazo = await client.post(
        f"/api/v1/identity/claims/{en_cola['claim_id']}/reject",
        headers=admin,
        json={"reason": "El nombre no coincide con el DNI"},
    )
    assert rechazo.status_code == 200

    cambio = await client.patch("/api/v1/auth/me", headers=worker, json={"full_name": "Ana Paz"})
    assert cambio.status_code == 200


@pytest.mark.asyncio
async def test_si_cambio_el_nombre_mientras_la_admin_miraba_no_se_aprueba(
    client, session_factory
):
    admin = await make_admin(client, session_factory, "nombre_carrera_admin@test.com")
    worker = await _persona_pendiente(client, "nombre_carrera@test.com")
    [en_cola] = (await client.get(PENDING, headers=admin)).json()
    visto = en_cola["full_name"]

    # El nombre cambia con la cola ya abierta en la pantalla de la admin (la
    # persona ya no puede hacerlo sola mientras se revisa; esta es la segunda
    # barrera, por si cambia por otra vía).
    async with session_factory() as session:
        user = (
            await session.execute(
                select(UserModel).where(UserModel.email == "nombre_carrera@test.com")
            )
        ).scalar_one()
        user.full_name = "Otra Persona"
        await session.commit()

    url = f"/api/v1/identity/claims/{en_cola['claim_id']}/approve"
    frenado = await client.post(
        url, headers=admin, json={"submitted_at": en_cola["submitted_at"], "full_name": visto}
    )
    assert frenado.status_code == 409
    assert "nombre" in frenado.json()["detail"]
    assert (await client.get(PENDING, headers=admin)).headers["X-Total-Count"] == "1"

    # Con el nombre que ahora muestra la cola, sí.
    [de_nuevo] = (await client.get(PENDING, headers=admin)).json()
    aprobado = await client.post(
        url,
        headers=admin,
        json={"submitted_at": de_nuevo["submitted_at"], "full_name": de_nuevo["full_name"]},
    )
    assert aprobado.status_code == 200


@pytest.mark.asyncio
async def test_sin_verificar_el_nombre_se_cambia_como_siempre(client):
    worker = await auth_headers(client, "worker", "nombre_libre@test.com")
    cambio = await client.patch("/api/v1/auth/me", headers=worker, json={"full_name": "Luz Sol"})
    assert cambio.status_code == 200
    assert cambio.json()["full_name"] == "Luz Sol"


@pytest.mark.asyncio
async def test_un_comercio_verificado_si_puede_cambiar_su_nombre(client, session_factory):
    """El sello del comercio es sobre el negocio (su constancia), no sobre el
    nombre de quien abrió la cuenta."""
    admin = await make_admin(client, session_factory, "nombre_comercio_admin@test.com")
    employer = await _comercio_pendiente(client, "nombre_comercio@test.com")
    claim_id = await _aprobar(client, admin)
    async with session_factory() as session:
        claim = await session.get(IdentityClaimModel, UUID(claim_id))
        assert claim.verified_name is None

    cambio = await client.patch(
        "/api/v1/auth/me", headers=employer, json={"full_name": "Nueva Encargada"}
    )
    assert cambio.status_code == 200


@pytest.mark.asyncio
async def test_la_admin_corrige_el_nombre_con_motivo(client, session_factory):
    admin = await make_admin(client, session_factory, "renombra_admin@test.com")
    worker = await _persona_pendiente(client, "renombra@test.com")
    claim_id = await _aprobar(client, admin)
    user_id = (await client.get("/api/v1/auth/me", headers=worker)).json()["id"]
    url = f"/api/v1/admin/users/{user_id}/name"

    sin_motivo = await client.put(url, headers=admin, json={"full_name": "Ana Paz"})
    assert sin_motivo.status_code == 422

    hecho = await client.put(
        url, headers=admin, json={"full_name": "Ana Paz", "reason": "Error de tipeo en el alta"}
    )
    assert hecho.status_code == 200, hecho.text
    assert hecho.json()["full_name"] == "Ana Paz"
    async with session_factory() as session:
        claim = await session.get(IdentityClaimModel, UUID(claim_id))
        assert claim.verified_name == "Ana Paz"
        assert claim.status == ClaimStatus.VERIFICADA.value

    # No-disclosure y permisos.
    ajeno = await client.put(
        f"/api/v1/admin/users/{uuid4()}/name",
        headers=admin,
        json={"full_name": "X Y", "reason": "no existe"},
    )
    assert ajeno.status_code == 404
    no_admin = await client.put(
        url, headers=worker, json={"full_name": "X Y", "reason": "yo misma"}
    )
    assert no_admin.status_code == 403


# --- Aviso diario a la admin ----------------------------------------------------


@pytest.fixture
def aviso(monkeypatch):
    queue_digest.reset_done_day()
    monkeypatch.setattr(settings, "admin_emails", "admin-aviso@oido.test")
    yield
    queue_digest.reset_done_day()


def _art(hour: int, day_offset: int = 0) -> datetime:
    base = datetime(2026, 12, 18, hour, 30, tzinfo=ARG_TZ)
    return base + timedelta(days=day_offset)


@pytest.mark.asyncio
async def test_el_aviso_sale_una_vez_por_dia(client, session_factory, aviso):
    await _persona_pendiente(client, "aviso_1@test.com")
    await _persona_pendiente(client, "aviso_2@test.com")
    sender = FakeEmailSender()

    # Antes de las 9 no sale, y pide volver a las 9 de hoy.
    temprano = await queue_digest.run_identity_queue_digest(
        email_sender=sender, sessions=session_factory, now=_art(8)
    )
    assert sender.sent == []
    assert temprano == datetime(2026, 12, 18, 12, 0)  # 9:00 ART en UTC, naive

    proxima = await queue_digest.run_identity_queue_digest(
        email_sender=sender, sessions=session_factory, now=_art(9)
    )
    assert len(sender.sent) == 1
    mail = sender.sent[0]
    assert mail.to == "admin-aviso@oido.test"
    assert "2 identidades" in mail.subject
    assert "/admin/verificacion" in mail.html
    assert mail.priority == EmailPriority.IMPORTANTE
    assert proxima == datetime(2026, 12, 19, 12, 0)

    # Otra pasada el mismo día, incluso tras un reinicio del proceso: no repite.
    queue_digest.reset_done_day()
    await queue_digest.run_identity_queue_digest(
        email_sender=sender, sessions=session_factory, now=_art(15)
    )
    assert len(sender.sent) == 1

    # Al día siguiente vuelve a salir.
    await queue_digest.run_identity_queue_digest(
        email_sender=sender, sessions=session_factory, now=_art(9, day_offset=1)
    )
    assert len(sender.sent) == 2


async def _marca_del_aviso(session_factory) -> list:
    async with session_factory() as session:
        return list(
            (
                await session.execute(
                    select(DailyNoticeModel).where(
                        DailyNoticeModel.name == queue_digest.NOTICE_NAME
                    )
                )
            ).scalars()
        )


@pytest.mark.asyncio
async def test_si_el_aviso_no_sale_se_reintenta_en_una_hora(client, session_factory, aviso):
    """El día quedaba marcado antes de mandar el mail: si no salía (proveedor
    caído, cupo de mails gastado), las identidades en espera no se avisaban
    hasta el día siguiente."""
    await _persona_pendiente(client, "aviso_caido@test.com")
    caido = FakeEmailSender(provider_down=True)
    proxima = await queue_digest.run_identity_queue_digest(
        email_sender=caido, sessions=session_factory, now=_art(9)
    )
    assert caido.sent == []
    assert await _marca_del_aviso(session_factory) == []
    assert proxima == datetime(2026, 12, 18, 13, 30)  # una hora después (10:30 ART)

    # Antes de la hora no insiste.
    proxima = await queue_digest.run_identity_queue_digest(
        email_sender=caido, sessions=session_factory, now=_art(9) + timedelta(minutes=10)
    )
    assert len(caido.down_attempts) == 1
    assert proxima == datetime(2026, 12, 18, 13, 30)

    # A la hora, con el proveedor de vuelta, sale; y ya no repite.
    sender = FakeEmailSender()
    proxima = await queue_digest.run_identity_queue_digest(
        email_sender=sender, sessions=session_factory, now=_art(10)
    )
    assert len(sender.sent) == 1
    assert proxima == datetime(2026, 12, 19, 12, 0)
    assert len(await _marca_del_aviso(session_factory)) == 1
    await queue_digest.run_identity_queue_digest(
        email_sender=sender, sessions=session_factory, now=_art(11)
    )
    assert len(sender.sent) == 1


@pytest.mark.asyncio
async def test_el_reintento_del_aviso_no_se_pierde_con_un_reinicio(
    client, session_factory, aviso
):
    await _persona_pendiente(client, "aviso_reinicio@test.com")
    sin_cupo = FakeEmailSender(blocked={EmailPriority.IMPORTANTE})
    await queue_digest.run_identity_queue_digest(
        email_sender=sin_cupo, sessions=session_factory, now=_art(9)
    )
    assert sin_cupo.sent == []

    queue_digest.reset_done_day()  # proceso nuevo: sólo queda lo de la base
    sender = FakeEmailSender()
    await queue_digest.run_identity_queue_digest(
        email_sender=sender, sessions=session_factory, now=_art(9) + timedelta(minutes=5)
    )
    assert len(sender.sent) == 1


@pytest.mark.asyncio
async def test_tras_tres_fallos_el_aviso_queda_para_manana(client, session_factory, aviso):
    """Un fallo que no se arregla solo no puede comerse el cupo de mails:
    tres intentos por día, y vale entre reinicios."""
    await _persona_pendiente(client, "aviso_tres_fallos@test.com")
    caido = FakeEmailSender(provider_down=True)
    for horas in range(3):
        proxima = await queue_digest.run_identity_queue_digest(
            email_sender=caido, sessions=session_factory, now=_art(9 + horas)
        )
    assert len(caido.down_attempts) == 3
    assert proxima == datetime(2026, 12, 19, 12, 0)  # mañana a las 9

    await queue_digest.run_identity_queue_digest(
        email_sender=caido, sessions=session_factory, now=_art(13)
    )
    queue_digest.reset_done_day()  # proceso nuevo
    await queue_digest.run_identity_queue_digest(
        email_sender=caido, sessions=session_factory, now=_art(14)
    )
    assert len(caido.down_attempts) == 3

    sender = FakeEmailSender()
    await queue_digest.run_identity_queue_digest(
        email_sender=sender, sessions=session_factory, now=_art(9, day_offset=1)
    )
    assert len(sender.sent) == 1


@pytest.mark.asyncio
async def test_sin_proveedor_de_mails_el_aviso_no_se_reintenta_sin_fin(
    client, session_factory, aviso, monkeypatch
):
    monkeypatch.setattr(settings, "resend_api_key", "")
    await _persona_pendiente(client, "aviso_sin_proveedor@test.com")
    proxima = await queue_digest.run_identity_queue_digest(
        sessions=session_factory, now=_art(9)
    )
    assert proxima == datetime(2026, 12, 19, 12, 0)
    assert len(await _marca_del_aviso(session_factory)) == 1


@pytest.mark.asyncio
async def test_con_la_cola_vacia_no_sale_ningun_mail(session_factory, aviso):
    sender = FakeEmailSender()
    await queue_digest.run_identity_queue_digest(
        email_sender=sender, sessions=session_factory, now=_art(10)
    )
    assert sender.sent == []
    async with session_factory() as session:
        filas = (await session.execute(select(DailyNoticeModel))).scalars().all()
    assert len(filas) == 1  # el día quedó resuelto: no vuelve a consultar


@pytest.mark.asyncio
async def test_sin_admins_configuradas_no_toca_la_base(session_factory, aviso, monkeypatch):
    monkeypatch.setattr(settings, "admin_emails", "")
    sender = FakeEmailSender()
    await queue_digest.run_identity_queue_digest(
        email_sender=sender, sessions=session_factory, now=_art(10)
    )
    assert sender.sent == []
    async with session_factory() as session:
        assert (await session.execute(select(DailyNoticeModel))).scalars().all() == []


@pytest.mark.asyncio
async def test_el_aviso_no_lleva_nombres_ni_mails_de_personas(client, session_factory, aviso):
    await _persona_pendiente(client, "aviso_privado@test.com")
    async with session_factory() as session:
        nombre = (
            await session.execute(
                select(UserModel.full_name).where(UserModel.email == "aviso_privado@test.com")
            )
        ).scalar_one()
    sender = FakeEmailSender()
    await queue_digest.run_identity_queue_digest(
        email_sender=sender, sessions=session_factory, now=_art(9)
    )
    assert "1 identidad espera" in sender.sent[0].subject
    assert nombre not in sender.sent[0].html
    assert "aviso_privado" not in sender.sent[0].html
