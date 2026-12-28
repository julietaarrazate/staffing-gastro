"""Tests de integración de la verificación de email (verify/resend)."""

import re
from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core import turnstile
from app.core.config import settings
from app.main import app
from app.modules.identity.application import services as identity_services
from app.modules.identity.infrastructure.models import EmailVerificationTokenModel, UserModel
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from tests.conftest import login, register_user

pytestmark = pytest.mark.asyncio

_TOKEN_RE = re.compile(r"token=([A-Za-z0-9_\-]+)")


def _extract_token(html: str) -> str:
    match = _TOKEN_RE.search(html)
    assert match is not None, f"no se encontró el token en el email: {html!r}"
    return match.group(1)


@pytest.fixture
def fake_email_sender():
    """Mismo doble que en test_password_reset.py, para capturar el email de
    verificación que se manda al registrarse."""
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_email_sender, None)


async def _set_token_field(
    session_factory: async_sessionmaker[AsyncSession], **values
) -> None:
    async with session_factory() as session:
        result = await session.execute(select(EmailVerificationTokenModel))
        model = result.scalars().first()
        assert model is not None
        for key, value in values.items():
            setattr(model, key, value)
        await session.commit()


async def test_register_sends_verification_email(
    client: AsyncClient, fake_email_sender: FakeEmailSender
):
    response = await register_user(client, email="nuevo@staffya.com")
    assert response.status_code == 201
    assert response.json()["user"]["is_verified"] is False

    assert len(fake_email_sender.sent) == 1
    assert fake_email_sender.sent[0].to == "nuevo@staffya.com"


async def test_verify_email_with_valid_token_marks_user_verified(
    client: AsyncClient, fake_email_sender: FakeEmailSender
):
    await register_user(client, email="verifica@staffya.com")
    token = _extract_token(fake_email_sender.sent[0].html)

    response = await client.post("/api/v1/auth/verify-email", json={"token": token})
    assert response.status_code == 204

    tokens = await login(client, "verifica@staffya.com")
    me = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {tokens['access_token']}"},
    )
    assert me.json()["is_verified"] is True


async def test_verify_email_invalid_token_returns_400(client: AsyncClient):
    response = await client.post(
        "/api/v1/auth/verify-email", json={"token": "un-token-inventado"}
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "Enlace inválido o vencido"


async def test_verify_email_expired_token_returns_400(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    await register_user(client, email="vencido@staffya.com")
    token = _extract_token(fake_email_sender.sent[0].html)

    await _set_token_field(
        session_factory, expires_at=datetime.now(timezone.utc) - timedelta(minutes=1)
    )

    response = await client.post("/api/v1/auth/verify-email", json={"token": token})
    assert response.status_code == 400


async def test_tocar_el_enlace_dos_veces_no_da_error(
    client: AsyncClient, fake_email_sender: FakeEmailSender
):
    """El enlace tocado dos veces (o abierto antes por un filtro de correo)
    decía «inválido o venció» con el mail ya confirmado, y la persona pedía
    otro mail que nunca llegaba (a una cuenta confirmada no se le reenvía).
    La segunda vez contesta bien y no hace nada: ni otra bienvenida."""
    await register_user(client, email="usado@staffya.com")
    token = _extract_token(fake_email_sender.sent[0].html)

    first = await client.post("/api/v1/auth/verify-email", json={"token": token})
    assert first.status_code == 204
    enviados = len(fake_email_sender.sent)

    second = await client.post("/api/v1/auth/verify-email", json={"token": token})
    assert second.status_code == 204
    assert len(fake_email_sender.sent) == enviados


async def test_un_enlace_vencido_con_la_cuenta_ya_confirmada_tampoco_da_error(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """El enlace venció sin usarse y la cuenta se confirmó por otro camino
    (otro enlace, Google, restablecer la contraseña)."""
    await register_user(client, email="vencido-ok@staffya.com")
    token = _extract_token(fake_email_sender.sent[0].html)
    async with session_factory() as session:
        await session.execute(
            update(UserModel)
            .where(UserModel.email == "vencido-ok@staffya.com")
            .values(is_verified=True)
        )
        await session.commit()
    await _set_token_field(
        session_factory, expires_at=datetime.now(timezone.utc) - timedelta(minutes=1)
    )
    enviados = len(fake_email_sender.sent)

    response = await client.post("/api/v1/auth/verify-email", json={"token": token})
    assert response.status_code == 204
    assert len(fake_email_sender.sent) == enviados
    # No se gasta: sigue sin usar.
    async with session_factory() as session:
        fila = (await session.execute(select(EmailVerificationTokenModel))).scalars().one()
        assert fila.used_at is None


async def test_un_enlace_ya_usado_no_confirma_una_cuenta_sin_confirmar(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """El enlace sigue siendo de un solo uso: gastado, no confirma nada. Sólo
    deja de dar error cuando la cuenta ya está confirmada."""
    await register_user(client, email="gastado@staffya.com")
    token = _extract_token(fake_email_sender.sent[0].html)
    await _set_token_field(session_factory, used_at=datetime.now(timezone.utc))

    response = await client.post("/api/v1/auth/verify-email", json={"token": token})
    assert response.status_code == 400
    assert response.json()["detail"] == "Enlace inválido o vencido"

    tokens = await login(client, "gastado@staffya.com")
    me = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {tokens['access_token']}"},
    )
    assert me.json()["is_verified"] is False


async def test_resend_verification_nonexistent_email_returns_202_and_sends_nothing(
    client: AsyncClient, fake_email_sender: FakeEmailSender
):
    response = await client.post(
        "/api/v1/auth/resend-verification", json={"email": "no-existe@staffya.com"}
    )
    assert response.status_code == 202
    assert fake_email_sender.sent == []


async def test_resend_verification_already_verified_sends_nothing(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """Confirmar el email dispara, además del email de confirmación (al
    registrarse), el de bienvenida — una sola vez, al confirmar por primera
    vez (ver `_send_welcome_email`). Por eso acá ya hay 2 antes de pedir el
    reenvío, no 1: lo que este test protege es que el reenvío posterior no
    sume un tercero."""
    await register_user(client, email="yaverificado@staffya.com")
    token = _extract_token(fake_email_sender.sent[0].html)
    await client.post("/api/v1/auth/verify-email", json={"token": token})
    assert len(fake_email_sender.sent) == 2
    assert fake_email_sender.sent[1].subject == "Ya estás en Oído: 3 cosas para que te lleguen turnos"

    response = await client.post(
        "/api/v1/auth/resend-verification", json={"email": "yaverificado@staffya.com"}
    )
    assert response.status_code == 202
    assert len(fake_email_sender.sent) == 2


async def test_resend_verification_is_silently_rate_limited(
    client: AsyncClient, fake_email_sender: FakeEmailSender
):
    """Un segundo pedido dentro de la ventana de 5 minutos no genera ni manda
    otro email (silencioso: sigue respondiendo 202 igual)."""
    await register_user(client, email="reenvio@staffya.com")
    assert len(fake_email_sender.sent) == 1

    response = await client.post(
        "/api/v1/auth/resend-verification", json={"email": "reenvio@staffya.com"}
    )
    assert response.status_code == 202
    assert len(fake_email_sender.sent) == 1


async def test_resend_verification_after_window_sends_new_token(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    await register_user(client, email="reenvio2@staffya.com")
    old_token = _extract_token(fake_email_sender.sent[0].html)

    await _set_token_field(
        session_factory, created_at=datetime.now(timezone.utc) - timedelta(minutes=10)
    )

    response = await client.post(
        "/api/v1/auth/resend-verification", json={"email": "reenvio2@staffya.com"}
    )
    assert response.status_code == 202
    assert len(fake_email_sender.sent) == 2
    new_token = _extract_token(fake_email_sender.sent[1].html)
    assert new_token != old_token

    verify = await client.post("/api/v1/auth/verify-email", json={"token": new_token})
    assert verify.status_code == 204


async def test_la_bienvenida_dice_que_verificar_es_obligatorio_si_la_regla_esta_activa(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    monkeypatch: pytest.MonkeyPatch,
):
    """Con la verificación obligatoria, un comercio no puede elegir a quien no
    está verificado: la bienvenida del trabajador no puede presentarla como un
    sello que suma. El servicio le pasa el ajuste a la plantilla."""
    from app.core.config import settings

    monkeypatch.setattr(settings, "verificacion_obligatoria", True)
    await register_user(client, email="regla-obligatoria@staffya.com")
    token = _extract_token(fake_email_sender.sent[0].html)
    await client.post("/api/v1/auth/verify-email", json={"token": token})

    bienvenida = fake_email_sender.sent[1].html
    assert "sin la identidad verificada no te pueden elegir" in bienvenida
    assert "ve el sello de perfil verificado" not in bienvenida


# --- El reenvío no se puede usar para gastar el cupo de mails de todos -------


async def _envejecer_enlaces(
    session_factory: async_sessionmaker[AsyncSession], cuanto: timedelta
) -> None:
    """Corre para atrás la fecha de todos los enlaces de confirmación."""
    async with session_factory() as session:
        for model in (await session.execute(select(EmailVerificationTokenModel))).scalars():
            model.created_at = model.created_at - cuanto
        await session.commit()


async def test_reenviar_la_confirmacion_tiene_un_tope_por_dia_por_cuenta(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """Sin tope salía un mail cada 5 minutos por cuenta, todo el día: con unas
    pocas cuentas sin confirmar alcanzaba para gastar el cupo diario, y ese día
    nadie más recibía su confirmación ni su «turno aceptado». Ahora son 5
    enlaces por cuenta cada 24 horas, contando el del alta."""
    tope = identity_services.EMAIL_VERIFICATION_MAX_PER_DAY
    await register_user(client, email="tope_conf@staffya.com")
    pedir = lambda: client.post(  # noqa: E731
        "/api/v1/auth/resend-verification", json={"email": "tope_conf@staffya.com"}
    )
    for _ in range(tope - 1):
        # Fuera de la espera de 5 minutos, dentro del mismo día.
        await _envejecer_enlaces(session_factory, timedelta(minutes=10))
        assert (await pedir()).status_code == 202
    assert len(fake_email_sender.sent) == tope

    # El siguiente responde igual (no revela nada) y no manda nada.
    await _envejecer_enlaces(session_factory, timedelta(minutes=10))
    assert (await pedir()).status_code == 202
    assert len(fake_email_sender.sent) == tope

    # Al otro día vuelve a poder.
    await _envejecer_enlaces(session_factory, timedelta(hours=24))
    assert (await pedir()).status_code == 202
    assert len(fake_email_sender.sent) == tope + 1


@pytest.fixture
def prender_turnstile(monkeypatch):
    """Prende el control de robot a mitad de la prueba (el alta y el ingreso
    de preparación van sin él). Vale un solo token, «token-bueno»."""

    def prender() -> None:
        monkeypatch.setattr(settings, "turnstile_secret_key", "clave-turnstile")
        turnstile.reset()

        async def falso_siteverify(token: str, ip: str) -> bool:
            return token == "token-bueno"

        monkeypatch.setattr(turnstile, "_siteverify", falso_siteverify)

    yield prender
    turnstile.reset()


async def test_reenviar_sin_sesion_pide_el_control_de_robot(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
    prender_turnstile,
):
    """El formulario de `/verificar-email` no pide sesión: sin el control,
    cualquiera con un programa le hacía mandar mails a una dirección ajena."""
    await register_user(client, email="sin_sesion@staffya.com")
    await _envejecer_enlaces(session_factory, timedelta(minutes=10))
    prender_turnstile()
    cuerpo = {"email": "sin_sesion@staffya.com"}

    sin_token = await client.post("/api/v1/auth/resend-verification", json=cuerpo)
    assert sin_token.status_code == 400
    assert "robot" in sin_token.json()["detail"]
    assert len(fake_email_sender.sent) == 1

    con_token = await client.post(
        "/api/v1/auth/resend-verification",
        json=cuerpo,
        headers={"X-Turnstile-Token": "token-bueno"},
    )
    assert con_token.status_code == 202
    assert len(fake_email_sender.sent) == 2


async def test_reenviar_desde_adentro_va_con_la_sesion_y_a_la_cuenta_propia(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
    prender_turnstile,
):
    """La banda de adentro de la app y la bienvenida no muestran el control de
    robot: piden el mail con la sesión, y sólo para la cuenta que entró."""
    await register_user(client, email="adentro@staffya.com")
    sesion = await login(client, "adentro@staffya.com")
    headers = {"Authorization": f"Bearer {sesion['access_token']}"}
    await _envejecer_enlaces(session_factory, timedelta(minutes=10))
    prender_turnstile()

    sin_sesion = await client.post("/api/v1/auth/me/resend-verification")
    assert sin_sesion.status_code == 401
    assert len(fake_email_sender.sent) == 1

    res = await client.post("/api/v1/auth/me/resend-verification", headers=headers)
    assert res.status_code == 202
    assert len(fake_email_sender.sent) == 2
    assert fake_email_sender.sent[1].to == "adentro@staffya.com"


async def test_reenviar_desde_adentro_respeta_el_mismo_tope(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """El tope es de la cuenta, no del camino: con sesión o sin ella."""
    tope = identity_services.EMAIL_VERIFICATION_MAX_PER_DAY
    await register_user(client, email="adentro_tope@staffya.com")
    sesion = await login(client, "adentro_tope@staffya.com")
    headers = {"Authorization": f"Bearer {sesion['access_token']}"}
    for _ in range(tope - 1):
        await _envejecer_enlaces(session_factory, timedelta(minutes=10))
        res = await client.post("/api/v1/auth/me/resend-verification", headers=headers)
        assert res.status_code == 202
    assert len(fake_email_sender.sent) == tope

    await _envejecer_enlaces(session_factory, timedelta(minutes=10))
    res = await client.post("/api/v1/auth/me/resend-verification", headers=headers)
    assert res.status_code == 202
    assert len(fake_email_sender.sent) == tope


# --- Con la sesión, el reenvío dice qué pasó (auditoría previa a la beta, X13) ---


def _faltan(body: dict) -> timedelta:
    return datetime.fromisoformat(body["retry_at"]) - datetime.now(timezone.utc)


async def test_reenviar_desde_adentro_dice_si_es_muy_pronto_y_desde_cuando_se_puede(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """La banda decía «Lo pedimos» aunque el pedido no mandara nada. Con la
    sesión no hay nada que esconder: es la cuenta propia."""
    await register_user(client, email="verdad@staffya.com")
    sesion = await login(client, "verdad@staffya.com")
    headers = {"Authorization": f"Bearer {sesion['access_token']}"}

    # Recién registrada: el mail del alta salió hace segundos.
    res = await client.post("/api/v1/auth/me/resend-verification", headers=headers)
    assert res.status_code == 202
    body = res.json()
    assert body["outcome"] == "too_soon"
    assert timedelta(minutes=4) < _faltan(body) <= identity_services.EMAIL_VERIFICATION_RESEND_WINDOW
    assert len(fake_email_sender.sent) == 1

    await _envejecer_enlaces(session_factory, timedelta(minutes=10))
    res = await client.post("/api/v1/auth/me/resend-verification", headers=headers)
    assert res.status_code == 202
    body = res.json()
    assert body["outcome"] == "sending"
    assert body["retry_at"] is None
    assert len(fake_email_sender.sent) == 2


async def test_reenviar_desde_adentro_dice_cuando_se_llego_al_tope_del_dia(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    tope = identity_services.EMAIL_VERIFICATION_MAX_PER_DAY
    await register_user(client, email="verdad_tope@staffya.com")
    sesion = await login(client, "verdad_tope@staffya.com")
    headers = {"Authorization": f"Bearer {sesion['access_token']}"}
    for _ in range(tope - 1):
        await _envejecer_enlaces(session_factory, timedelta(minutes=10))
        res = await client.post("/api/v1/auth/me/resend-verification", headers=headers)
        assert res.json()["outcome"] == "sending"

    await _envejecer_enlaces(session_factory, timedelta(minutes=10))
    res = await client.post("/api/v1/auth/me/resend-verification", headers=headers)
    assert res.status_code == 202
    body = res.json()
    assert body["outcome"] == "daily_cap"
    # Se libera cuando el más viejo de los cinco cumple 24 horas: el del alta,
    # que las corridas de arriba envejecieron 50 minutos.
    assert timedelta(hours=23) < _faltan(body) < identity_services.EMAIL_VERIFICATION_DAY
    assert len(fake_email_sender.sent) == tope


async def test_reenviar_con_el_tope_recien_alcanzado_no_promete_cinco_minutos(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """Lo encontró quien revisó X13: con el quinto enlace recién salido, el
    pedido contestaba «muy pronto» y la pantalla prometía otro mail en cinco
    minutos. A esa hora el tope del día lo iba a frenar igual."""
    tope = identity_services.EMAIL_VERIFICATION_MAX_PER_DAY
    await register_user(client, email="verdad_quinto@staffya.com")
    sesion = await login(client, "verdad_quinto@staffya.com")
    headers = {"Authorization": f"Bearer {sesion['access_token']}"}
    for _ in range(tope - 1):
        await _envejecer_enlaces(session_factory, timedelta(minutes=10))
        res = await client.post("/api/v1/auth/me/resend-verification", headers=headers)
        assert res.json()["outcome"] == "sending"

    # Enseguida, sin esperar: el quinto enlace tiene segundos.
    res = await client.post("/api/v1/auth/me/resend-verification", headers=headers)
    assert res.status_code == 202
    body = res.json()
    assert body["outcome"] == "daily_cap"
    assert timedelta(hours=23) < _faltan(body) < identity_services.EMAIL_VERIFICATION_DAY
    assert len(fake_email_sender.sent) == tope


async def test_reenviar_con_el_tope_por_liberarse_no_promete_antes_de_los_cinco_minutos(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """Lo encontró la segunda revisión de X13: con el más viejo de los cinco
    enlaces a dos minutos de cumplir el día y el último recién salido, la
    hora prometida era «en dos minutos», y a esa hora todavía frenaba la
    espera de cinco minutos del último."""
    tope = identity_services.EMAIL_VERIFICATION_MAX_PER_DAY
    await register_user(client, email="verdad_borde@staffya.com")
    sesion = await login(client, "verdad_borde@staffya.com")
    headers = {"Authorization": f"Bearer {sesion['access_token']}"}
    # El primero queda a 23 h 58 min; los otros cuatro, con seis minutos entre sí.
    esperas = [timedelta(hours=23, minutes=40)] + [timedelta(minutes=6)] * (tope - 2)
    for espera in esperas:
        await _envejecer_enlaces(session_factory, espera)
        res = await client.post("/api/v1/auth/me/resend-verification", headers=headers)
        assert res.json()["outcome"] == "sending"

    res = await client.post("/api/v1/auth/me/resend-verification", headers=headers)
    body = res.json()
    assert body["outcome"] == "daily_cap"
    # No «en dos minutos» (cuando el más viejo cumple el día): a esa hora
    # el último enlace todavía no cumplió sus cinco minutos.
    espera_corta = identity_services.EMAIL_VERIFICATION_RESEND_WINDOW
    assert espera_corta - timedelta(seconds=30) < _faltan(body) <= espera_corta

    # Y a la hora prometida, de verdad se puede.
    await _envejecer_enlaces(session_factory, _faltan(body) + timedelta(seconds=1))
    res = await client.post("/api/v1/auth/me/resend-verification", headers=headers)
    assert res.json()["outcome"] == "sending"


async def test_reenviar_desde_adentro_con_el_mail_ya_confirmado_lo_dice(
    client: AsyncClient, fake_email_sender: FakeEmailSender
):
    await register_user(client, email="verdad_lista@staffya.com")
    token = _extract_token(fake_email_sender.sent[0].html)
    await client.post("/api/v1/auth/verify-email", json={"token": token})
    sesion = await login(client, "verdad_lista@staffya.com")
    headers = {"Authorization": f"Bearer {sesion['access_token']}"}
    enviados = len(fake_email_sender.sent)

    res = await client.post("/api/v1/auth/me/resend-verification", headers=headers)
    assert res.status_code == 202
    assert res.json()["outcome"] == "already_verified"
    assert len(fake_email_sender.sent) == enviados


async def test_reenviar_sin_sesion_sigue_contestando_siempre_lo_mismo(
    client: AsyncClient,
    fake_email_sender: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """Sin sesión no se sabe quién pregunta: la respuesta no puede decir si la
    cuenta existe, si está confirmada ni cuándo se le mandó un mail."""
    await register_user(client, email="verdad_afuera@staffya.com")
    cuerpos = []
    for email in ("verdad_afuera@staffya.com", "no_existe@staffya.com"):
        res = await client.post("/api/v1/auth/resend-verification", json={"email": email})
        assert res.status_code == 202
        cuerpos.append(res.json())
    await _envejecer_enlaces(session_factory, timedelta(minutes=10))
    res = await client.post(
        "/api/v1/auth/resend-verification", json={"email": "verdad_afuera@staffya.com"}
    )
    cuerpos.append(res.json())
    assert len(fake_email_sender.sent) == 2
    assert all(c == cuerpos[0] for c in cuerpos)
    assert set(cuerpos[0]) == {"message"}
