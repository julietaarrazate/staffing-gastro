"""Corregir la dirección antes de confirmarla (auditoría antes de la beta, X1).

Quien escribía mal su mail al registrarse no tenía cómo arreglarlo: la
confirmación salía a una dirección que no era suya, y sin confirmar no se
puede publicar ni postularse. Ahora la cuenta sin confirmar cambia la
dirección con su contraseña, y el enlace que salió a la equivocada deja de
servir."""

import re
from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.main import app
from app.modules.identity.api import routes as identity_routes
from app.modules.identity.application import services as identity_services
from app.modules.identity.api.dependencies import get_google_verifier
from app.modules.identity.domain.exceptions import EmailAlreadyConfirmedError
from app.modules.identity.domain.google_verifier import GoogleIdentity
from app.modules.identity.domain.value_objects import NO_PASSWORD_HASH
from app.modules.identity.infrastructure.models import (
    EmailVerificationTokenModel,
    PasswordResetTokenModel,
    UserModel,
)
from app.modules.identity.infrastructure.repositories import SqlAlchemyUserRepository
from app.modules.notification.api.dependencies import get_email_sender
from app.modules.notification.domain.email_sender import EmailPriority
from app.modules.notification.infrastructure.fake_email_sender import FakeEmailSender
from tests.test_google_auth import _FakeGoogleVerifier
from tests.conftest import (
    DEFAULT_PASSWORD,
    access_token_of,
    confirm_email,
    login,
    promote_to_admin,
    register_user,
)

pytestmark = pytest.mark.asyncio

_TOKEN_RE = re.compile(r"token=([A-Za-z0-9_\-]+)")
MAL = "ana.mozo@gmial.com"
BIEN = "ana.mozo@gmail.com"


def _token(html: str) -> str:
    match = _TOKEN_RE.search(html)
    assert match is not None, f"no se encontró el token en el email: {html!r}"
    return match.group(1)


@pytest.fixture
def mails():
    fake = FakeEmailSender()
    app.dependency_overrides[get_email_sender] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_email_sender, None)


async def _alta(client: AsyncClient, email: str = MAL, **kwargs) -> dict:
    """Registra la cuenta y devuelve los encabezados de su sesión."""
    response = await register_user(client, email=email, **kwargs)
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {access_token_of(response)}"}


async def _corregir(
    client: AsyncClient, headers: dict, email: str = BIEN, password: str = DEFAULT_PASSWORD
):
    return await client.post(
        "/api/v1/auth/me/email", json={"email": email, "password": password}, headers=headers
    )


async def _yo(client: AsyncClient, headers: dict) -> dict:
    return (await client.get("/api/v1/auth/me", headers=headers)).json()


async def test_corregir_cambia_la_direccion_y_manda_la_confirmacion_a_la_nueva(
    client: AsyncClient, mails: FakeEmailSender
):
    headers = await _alta(client)
    assert [m.to for m in mails.sent] == [MAL]

    response = await _corregir(client, headers)

    assert response.status_code == 200, response.text
    assert response.json() == {"email": BIEN, "mail_sent": True}
    assert [m.to for m in mails.sent] == [MAL, BIEN]
    yo = await _yo(client, headers)
    assert yo["email"] == BIEN
    assert yo["is_verified"] is False
    # Sigue frenada hasta que confirme: corregir no es confirmar.
    assert yo["email_confirmation_required"] is True


async def test_se_entra_con_la_direccion_nueva_y_ya_no_con_la_vieja(
    client: AsyncClient, mails: FakeEmailSender
):
    headers = await _alta(client)
    await _corregir(client, headers)

    assert "access_token" in await login(client, BIEN)
    vieja = await client.post(
        "/api/v1/auth/login", json={"email": MAL, "password": DEFAULT_PASSWORD}
    )
    assert vieja.status_code == 401


async def test_el_enlace_que_salio_a_la_direccion_equivocada_ya_no_confirma(
    client: AsyncClient, mails: FakeEmailSender
):
    """Lo que no puede pasar: quien recibió el mail en la dirección mal
    escrita (que puede ser de otra persona) toca el enlace y deja confirmada
    la dirección nueva, que nadie comprobó."""
    headers = await _alta(client)
    enlace_viejo = _token(mails.sent[0].html)
    await _corregir(client, headers)

    response = await client.post("/api/v1/auth/verify-email", json={"token": enlace_viejo})

    assert response.status_code == 400
    assert (await _yo(client, headers))["is_verified"] is False


async def test_el_enlace_que_salio_a_la_direccion_nueva_confirma(
    client: AsyncClient, mails: FakeEmailSender
):
    headers = await _alta(client)
    await _corregir(client, headers)
    enlace_nuevo = _token(mails.sent[1].html)

    response = await client.post("/api/v1/auth/verify-email", json={"token": enlace_nuevo})

    assert response.status_code == 204
    yo = await _yo(client, headers)
    assert yo["is_verified"] is True
    assert yo["email"] == BIEN


async def test_el_enlace_viejo_tocado_despues_de_confirmar_no_da_error_ni_cambia_nada(
    client: AsyncClient, mails: FakeEmailSender
):
    """Como cualquier enlace viejo de una cuenta ya confirmada: no da error."""
    headers = await _alta(client)
    enlace_viejo = _token(mails.sent[0].html)
    await _corregir(client, headers)
    await client.post("/api/v1/auth/verify-email", json={"token": _token(mails.sent[1].html)})

    response = await client.post("/api/v1/auth/verify-email", json={"token": enlace_viejo})

    assert response.status_code == 204
    assert (await _yo(client, headers))["email"] == BIEN


async def test_sin_la_contrasena_correcta_no_se_cambia(
    client: AsyncClient, mails: FakeEmailSender
):
    headers = await _alta(client)

    response = await _corregir(client, headers, password="no-es-mi-clave")

    assert response.status_code == 400
    assert response.json()["detail"] == identity_routes.EMAIL_CORRECTION_WRONG_PASSWORD_DETAIL
    assert (await _yo(client, headers))["email"] == MAL
    assert [m.to for m in mails.sent] == [MAL]


async def test_sin_sesion_no_se_corrige(client: AsyncClient, mails: FakeEmailSender):
    await _alta(client)
    client.cookies.clear()

    response = await client.post(
        "/api/v1/auth/me/email", json={"email": BIEN, "password": DEFAULT_PASSWORD}
    )

    assert response.status_code == 401


async def test_una_direccion_que_ya_tiene_cuenta_no_se_toma(
    client: AsyncClient, mails: FakeEmailSender
):
    await _alta(client, email=BIEN, full_name="La dueña")
    client.cookies.clear()
    headers = await _alta(client, email=MAL)

    response = await _corregir(client, headers, email=BIEN)

    assert response.status_code == 409
    assert response.json()["detail"] == identity_routes.EMAIL_CORRECTION_TAKEN_DETAIL
    assert (await _yo(client, headers))["email"] == MAL


async def test_con_la_contrasena_mal_no_se_averigua_si_una_direccion_tiene_cuenta(
    client: AsyncClient, mails: FakeEmailSender
):
    """La contraseña se comprueba antes de mirar la dirección nueva: con una
    sesión ajena no se puede recorrer mails para ver cuáles tienen cuenta."""
    await _alta(client, email=BIEN, full_name="La dueña")
    client.cookies.clear()
    headers = await _alta(client, email=MAL)

    existe = await _corregir(client, headers, email=BIEN, password="no-es-mi-clave")
    no_existe = await _corregir(
        client, headers, email="nadie@gmail.com", password="no-es-mi-clave"
    )

    assert existe.status_code == no_existe.status_code == 400
    assert existe.json() == no_existe.json()


async def test_la_misma_direccion_no_es_una_correccion(
    client: AsyncClient, mails: FakeEmailSender
):
    headers = await _alta(client)

    response = await _corregir(client, headers, email=MAL.upper())

    assert response.status_code == 400
    assert response.json()["detail"] == identity_routes.EMAIL_CORRECTION_SAME_DETAIL
    assert [m.to for m in mails.sent] == [MAL]


async def test_la_direccion_nueva_se_guarda_en_minusculas(
    client: AsyncClient, mails: FakeEmailSender
):
    headers = await _alta(client)

    response = await _corregir(client, headers, email="Ana.Mozo@Gmail.com")

    assert response.status_code == 200
    assert (await _yo(client, headers))["email"] == BIEN


async def test_una_cuenta_confirmada_no_cambia_su_direccion_por_aca(
    client: AsyncClient,
    mails: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    headers = await _alta(client)
    await confirm_email(session_factory, MAL)

    response = await _corregir(client, headers)

    assert response.status_code == 409
    assert response.json()["detail"] == identity_routes.EMAIL_CORRECTION_NOT_ALLOWED_DETAIL
    assert (await _yo(client, headers))["email"] == MAL
    assert [m.to for m in mails.sent] == [MAL]


async def test_una_cuenta_de_administracion_no_cambia_su_direccion_por_aca(
    client: AsyncClient,
    mails: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    headers = await _alta(client, email="admin_nueva@gmial.com")
    await promote_to_admin(session_factory, "admin_nueva@gmial.com")
    async with session_factory() as session:
        await session.execute(update(UserModel).values(is_verified=False))
        await session.commit()

    response = await _corregir(client, headers, email="admin_nueva@gmail.com")

    assert response.status_code in (401, 403, 409)
    async with session_factory() as session:
        emails = (await session.execute(select(UserModel.email))).scalars().all()
    assert emails == ["admin_nueva@gmial.com"]


async def test_una_direccion_reservada_se_contesta_como_ya_registrada(
    client: AsyncClient, mails: FakeEmailSender
):
    headers = await _alta(client)
    reservada = next(iter(identity_services.SHARED_ACCOUNT_EMAILS))
    assert identity_services.is_reserved_email(reservada)

    response = await _corregir(client, headers, email=reservada)

    assert response.status_code == 409
    assert (await _yo(client, headers))["email"] == MAL


async def test_corregir_no_espera_los_cinco_minutos_del_reenvio(
    client: AsyncClient, mails: FakeEmailSender
):
    """Lo normal es darse cuenta segundos después del alta: el mail a la
    dirección nueva sale enseguida, aunque el del alta sea de recién."""
    headers = await _alta(client)

    response = await _corregir(client, headers)

    assert response.json()["mail_sent"] is True
    assert mails.sent[-1].to == BIEN


async def test_corregir_cuenta_en_el_tope_de_mails_del_dia(
    client: AsyncClient,
    mails: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """Cada corrección manda un mail del cupo, que es de todos: con el tope
    de enlaces del día alcanzado no se corrige (y no queda la dirección
    cambiada sin su mail)."""
    tope = identity_services.EMAIL_VERIFICATION_MAX_PER_DAY
    headers = await _alta(client)
    for n in range(tope - 1):
        ok = await _corregir(client, headers, email=f"ana{n}@gmail.com")
        assert ok.status_code == 200, ok.text
    assert len(mails.sent) == tope

    response = await _corregir(client, headers, email=BIEN)

    assert response.status_code == 429
    detalle = response.json()["detail"]
    assert detalle["code"] == identity_routes.EMAIL_CORRECTION_DAILY_CAP_CODE
    assert detalle["retry_at"] is not None
    assert (await _yo(client, headers))["email"] == f"ana{tope - 2}@gmail.com"
    assert len(mails.sent) == tope

    # Al día siguiente vuelve a haber lugar.
    async with session_factory() as session:
        for model in (await session.execute(select(EmailVerificationTokenModel))).scalars():
            model.created_at = model.created_at - timedelta(hours=25)
        await session.commit()
    assert (await _corregir(client, headers, email=BIEN)).status_code == 200


async def test_hasta_tres_correcciones_por_dia_por_cuenta(
    client: AsyncClient, mails: FakeEmailSender
):
    headers = await _alta(client)
    settings.rate_limit_enabled = True
    try:
        identity_routes._email_correction_per_day._hits.clear()
        identity_routes._email_correction_attempts._hits.clear()
        for n in range(3):
            assert (await _corregir(client, headers, email=f"ana{n}@gmail.com")).status_code == 200
        cuarta = await _corregir(client, headers, email=BIEN)
    finally:
        settings.rate_limit_enabled = False
        identity_routes._email_correction_per_day._hits.clear()
        identity_routes._email_correction_attempts._hits.clear()

    assert cuarta.status_code == 429
    assert (await _yo(client, headers))["email"] == "ana2@gmail.com"


async def test_una_correccion_fallida_no_gasta_las_tres_del_dia(
    client: AsyncClient, mails: FakeEmailSender
):
    headers = await _alta(client)
    settings.rate_limit_enabled = True
    try:
        identity_routes._email_correction_per_day._hits.clear()
        identity_routes._email_correction_attempts._hits.clear()
        for _ in range(4):
            assert (await _corregir(client, headers, password="no-es-mi-clave")).status_code == 400
        buena = await _corregir(client, headers)
    finally:
        settings.rate_limit_enabled = False
        identity_routes._email_correction_per_day._hits.clear()
        identity_routes._email_correction_attempts._hits.clear()

    assert buena.status_code == 200


async def test_la_contrasena_no_se_prueba_sin_fin(client: AsyncClient, mails: FakeEmailSender):
    """Con una sesión robada no se adivina la contraseña por acá."""
    headers = await _alta(client)
    settings.rate_limit_enabled = True
    try:
        identity_routes._email_correction_per_day._hits.clear()
        identity_routes._email_correction_attempts._hits.clear()
        tope = identity_routes._email_correction_attempts.max_attempts
        for _ in range(tope):
            assert (await _corregir(client, headers, password="no-es-mi-clave")).status_code == 400
        siguiente = await _corregir(client, headers)
    finally:
        settings.rate_limit_enabled = False
        identity_routes._email_correction_per_day._hits.clear()
        identity_routes._email_correction_attempts._hits.clear()

    assert siguiente.status_code == 429
    assert (await _yo(client, headers))["email"] == MAL


async def test_si_el_mail_no_puede_salir_la_direccion_igual_queda_corregida_y_se_dice(
    client: AsyncClient, mails: FakeEmailSender
):
    """Sin cupo o con el proveedor caído, la dirección queda bien y la
    respuesta lo cuenta, para que la pantalla no diga «salió»."""
    headers = await _alta(client)
    mails.blocked = set(EmailPriority)

    response = await _corregir(client, headers)

    assert response.status_code == 200
    assert response.json() == {"email": BIEN, "mail_sent": False}
    assert (await _yo(client, headers))["email"] == BIEN


async def test_confirmar_y_corregir_a_la_vez_no_confirma_la_direccion_nueva(
    client: AsyncClient,
    mails: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """La carrera: el enlace viejo se validó contra la dirección vieja y,
    antes de que se escriba «confirmada», la persona corrige. La escritura
    lleva la versión del enlace, así que no confirma la dirección nueva."""
    headers = await _alta(client)
    async with session_factory() as session:
        repo = SqlAlchemyUserRepository(session)
        user = await repo.get_by_email(MAL)
        assert user is not None
        version_del_enlace = user.email_version

    await _corregir(client, headers)

    async with session_factory() as session:
        confirmo = await SqlAlchemyUserRepository(session).confirm_email(
            user.id, version_del_enlace
        )
    assert confirmo is False
    assert (await _yo(client, headers))["is_verified"] is False


async def test_corregir_y_confirmar_a_la_vez_no_cambia_una_direccion_confirmada(
    client: AsyncClient,
    mails: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """La carrera al revés: la corrección leyó la cuenta sin confirmar y,
    antes de escribir, la persona confirmó desde el mail. No se pisa una
    dirección ya confirmada."""
    await _alta(client)
    async with session_factory() as session:
        repo = SqlAlchemyUserRepository(session)
        leida = await repo.get_by_email(MAL)
        assert leida is not None
    await confirm_email(session_factory, MAL)

    async with session_factory() as session:
        with pytest.raises(EmailAlreadyConfirmedError):
            await SqlAlchemyUserRepository(session).change_unconfirmed_email(leida, BIEN)

    async with session_factory() as session:
        emails = (await session.execute(select(UserModel.email))).scalars().all()
    assert emails == [MAL]


# --- Los enlaces de «recuperar contraseña» que salieron a la dirección vieja -

OTRA_CLAVE = "OtraClave123!segura"


async def _pedir_recuperacion(client: AsyncClient, email: str) -> None:
    response = await client.post("/api/v1/auth/forgot-password", json={"email": email})
    assert response.status_code == 202, response.text


async def _usar_recuperacion(client: AsyncClient, token: str, clave: str = OTRA_CLAVE):
    return await client.post(
        "/api/v1/auth/reset-password", json={"token": token, "new_password": clave}
    )


async def test_el_enlace_de_recuperacion_que_salio_a_la_direccion_vieja_ya_no_sirve(
    client: AsyncClient, mails: FakeEmailSender
):
    """Lo que encontró la revisión: quien recibe en la casilla equivocada el
    mail de «recuperar contraseña» (lo pide con la dirección mal escrita, que
    es la suya) se quedaba con la cuenta después de la corrección: cambiaba
    la contraseña, le cerraba las sesiones a la dueña y dejaba confirmada la
    dirección nueva."""
    headers = await _alta(client)
    await _pedir_recuperacion(client, MAL)
    recuperacion = _token(mails.sent[-1].html)
    assert mails.sent[-1].to == MAL

    assert (await _corregir(client, headers)).status_code == 200
    usado = await _usar_recuperacion(client, recuperacion)

    assert usado.status_code == 400, usado.text
    # La contraseña es la de la dueña, que sigue con su sesión y sin confirmar.
    assert "access_token" in await login(client, BIEN)
    con_la_del_extranio = await client.post(
        "/api/v1/auth/login", json={"email": BIEN, "password": OTRA_CLAVE}
    )
    assert con_la_del_extranio.status_code == 401
    yo = await _yo(client, headers)
    assert yo["email"] == BIEN
    assert yo["is_verified"] is False


async def test_la_recuperacion_pedida_despues_de_corregir_sale_a_la_nueva_y_sirve(
    client: AsyncClient, mails: FakeEmailSender
):
    headers = await _alta(client)
    assert (await _corregir(client, headers)).status_code == 200

    await _pedir_recuperacion(client, BIEN)
    assert mails.sent[-1].to == BIEN
    usado = await _usar_recuperacion(client, _token(mails.sent[-1].html))

    assert usado.status_code in (200, 204), usado.text
    assert "access_token" in await login(client, BIEN, OTRA_CLAVE)
    # Con la dirección vieja no hay cuenta: no sale nada.
    antes = len(mails.sent)
    await _pedir_recuperacion(client, MAL)
    assert len(mails.sent) == antes


async def test_sin_corregir_la_recuperacion_sigue_andando_y_confirma_el_mail(
    client: AsyncClient, mails: FakeEmailSender
):
    """Lo de siempre no cambia: el enlace llegó a su casilla y lo usó."""
    await _alta(client)
    await _pedir_recuperacion(client, MAL)

    usado = await _usar_recuperacion(client, _token(mails.sent[-1].html))

    assert usado.status_code in (200, 204), usado.text
    tokens = await login(client, MAL, OTRA_CLAVE)
    yo = await _yo(client, {"Authorization": f"Bearer {tokens['access_token']}"})
    assert yo["is_verified"] is True


async def test_recuperar_y_corregir_a_la_vez_no_le_da_la_cuenta_a_la_casilla_vieja(
    client: AsyncClient,
    mails: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """La carrera: el enlace de recuperación se validó contra la dirección
    vieja y, antes de escribir la contraseña, la persona corrige. La escritura
    lleva la versión de la dirección leída: no cambia la contraseña, no
    confirma y no gasta el enlace."""
    headers = await _alta(client)
    await _pedir_recuperacion(client, MAL)
    async with session_factory() as session:
        leida = await SqlAlchemyUserRepository(session).get_by_email(MAL)
        assert leida is not None
        enlace = (await session.execute(select(PasswordResetTokenModel))).scalar_one()
        enlace_id = enlace.id

    assert (await _corregir(client, headers)).status_code == 200

    leida.hashed_password = "hash-del-extranio"
    leida.verify()
    async with session_factory() as session:
        cambio = await SqlAlchemyUserRepository(session).change_credentials(
            leida, now=datetime.now(timezone.utc), consuming_reset_token=enlace_id
        )

    assert cambio is False
    async with session_factory() as session:
        cuenta = (await session.execute(select(UserModel))).scalar_one()
        enlace = (await session.execute(select(PasswordResetTokenModel))).scalar_one()
    assert cuenta.email == BIEN
    assert cuenta.is_verified is False
    assert cuenta.hashed_password != "hash-del-extranio"
    assert enlace.used_at is None
    # La dueña sigue adentro: no se le cerraron las sesiones.
    assert (await _yo(client, headers))["email"] == BIEN


async def test_un_enlace_de_recuperacion_pedido_justo_antes_de_corregir_nace_vencido(
    client: AsyncClient,
    mails: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """La otra carrera: el pedido de recuperación leyó la cuenta con la
    dirección vieja y guarda el enlace después de la corrección. El enlace
    lleva la versión de la dirección a la que sale el mail (la vieja), así
    que no sirve."""
    headers = await _alta(client)
    await _pedir_recuperacion(client, MAL)
    recuperacion = _token(mails.sent[-1].html)
    assert (await _corregir(client, headers)).status_code == 200
    # Como si el enlace se hubiera guardado después de la corrección: sin
    # usar, vigente, con la versión de la dirección a la que salió.
    async with session_factory() as session:
        enlace = (await session.execute(select(PasswordResetTokenModel))).scalar_one()
        cuenta = (await session.execute(select(UserModel))).scalar_one()
        assert enlace.used_at is None
        assert enlace.email_version == cuenta.email_version - 1

    assert (await _usar_recuperacion(client, recuperacion)).status_code == 400


async def test_despues_de_corregir_se_puede_pedir_la_recuperacion_sin_esperar_al_enlace_viejo(
    client: AsyncClient, mails: FakeEmailSender
):
    """Lo encontró la segunda revisión: el enlace que salió a la dirección
    vieja ya no sirve, pero seguía contando como «uno pedido hace menos de 5
    minutos». Quien corregía y pedía la recuperación a la dirección buena
    recibía un «listo» y ningún mail."""
    headers = await _alta(client)
    await _pedir_recuperacion(client, MAL)
    assert (await _corregir(client, headers)).status_code == 200
    antes = len(mails.sent)

    await _pedir_recuperacion(client, BIEN)

    assert len(mails.sent) == antes + 1
    assert mails.sent[-1].to == BIEN
    assert "/restablecer?token=" in mails.sent[-1].html
    usado = await _usar_recuperacion(client, _token(mails.sent[-1].html))
    assert usado.status_code in (200, 204), usado.text
    # La espera sigue valiendo para los enlaces de la dirección de hoy.
    antes = len(mails.sent)
    await _pedir_recuperacion(client, BIEN)
    await _pedir_recuperacion(client, BIEN)
    assert len(mails.sent) == antes + 1


async def test_los_pedidos_a_la_direccion_vieja_no_gastan_el_tope_del_dia_de_la_nueva(
    client: AsyncClient,
    mails: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    headers = await _alta(client)
    for _ in range(identity_services.PASSWORD_RESET_MAX_PER_DAY):
        await _pedir_recuperacion(client, MAL)
        # Fuera de la espera de 5 minutos, adentro del día.
        async with session_factory() as session:
            await session.execute(
                update(PasswordResetTokenModel).values(
                    created_at=datetime.now(timezone.utc) - timedelta(minutes=10)
                )
            )
            await session.commit()
    assert [m.to for m in mails.sent].count(MAL) == 1 + identity_services.PASSWORD_RESET_MAX_PER_DAY
    assert (await _corregir(client, headers)).status_code == 200
    antes = len(mails.sent)

    await _pedir_recuperacion(client, BIEN)

    assert len(mails.sent) == antes + 1
    assert mails.sent[-1].to == BIEN


async def test_entrar_con_google_y_corregir_a_la_vez_no_le_da_la_cuenta_a_la_casilla_vieja(
    client: AsyncClient,
    mails: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
    monkeypatch,
):
    """La carrera con Google (segunda revisión): quien tiene la casilla de la
    dirección mal escrita entra con Google; el ingreso lee la cuenta y, antes
    de que la tome («verificada, sin contraseña, sesiones cerradas»), la
    dueña corrige la dirección. Google probó la dirección vieja: no se queda
    con la cuenta, que ya tiene otra."""
    headers = await _alta(client)
    escribir = SqlAlchemyUserRepository.change_credentials

    async def la_duenia_corrige_justo_antes(self, user, *, now, consuming_reset_token=None):
        async with session_factory() as session:
            repo = SqlAlchemyUserRepository(session)
            actual = await repo.get_by_id(user.id)
            await repo.change_unconfirmed_email(actual, BIEN)
        return await escribir(self, user, now=now, consuming_reset_token=consuming_reset_token)

    monkeypatch.setattr(
        SqlAlchemyUserRepository, "change_credentials", la_duenia_corrige_justo_antes
    )
    app.dependency_overrides[get_google_verifier] = lambda: _FakeGoogleVerifier(
        GoogleIdentity(email=MAL, email_verified=True, full_name="Otra Persona")
    )
    try:
        ingreso = await client.post("/api/v1/auth/google", json={"id_token": "tok"})
    finally:
        app.dependency_overrides.pop(get_google_verifier, None)

    assert ingreso.status_code == 401, ingreso.text
    assert "access_token" not in ingreso.text
    async with session_factory() as session:
        cuenta = (await session.execute(select(UserModel))).scalar_one()
    assert cuenta.email == BIEN
    assert cuenta.is_verified is False
    assert cuenta.hashed_password != NO_PASSWORD_HASH
    # La dueña sigue adentro y entra con su contraseña.
    assert (await _yo(client, headers))["email"] == BIEN
    assert "access_token" in await login(client, BIEN)


async def test_sin_correccion_de_por_medio_google_sigue_tomando_la_cuenta_sin_confirmar(
    client: AsyncClient, mails: FakeEmailSender, session_factory: async_sessionmaker[AsyncSession]
):
    """Lo de siempre no cambia: Google prueba la dirección de la cuenta y la
    cuenta queda de quien la probó."""
    await _alta(client, email=BIEN)
    app.dependency_overrides[get_google_verifier] = lambda: _FakeGoogleVerifier(
        GoogleIdentity(email=BIEN, email_verified=True, full_name="Ana Mozo")
    )
    try:
        ingreso = await client.post("/api/v1/auth/google", json={"id_token": "tok"})
    finally:
        app.dependency_overrides.pop(get_google_verifier, None)

    assert ingreso.status_code == 200, ingreso.text
    async with session_factory() as session:
        cuenta = (await session.execute(select(UserModel))).scalar_one()
    assert cuenta.is_verified is True
    assert cuenta.hashed_password == NO_PASSWORD_HASH


async def test_corregir_borra_los_rechazos_que_eran_de_la_direccion_anterior(
    client: AsyncClient,
    mails: FakeEmailSender,
    session_factory: async_sessionmaker[AsyncSession],
):
    """El proveedor rechazó tres veces la dirección mal escrita y la cuenta
    quedó fuera del reintento automático. Si al corregir el mail justo no
    sale, la dirección buena tiene que volver a entrar en ese reintento."""
    headers = await _alta(client)
    async with session_factory() as session:
        await session.execute(
            update(UserModel).values(
                confirmation_sent_at=None,
                confirmation_failed_attempts=3,
                confirmation_last_attempt_at=datetime.now(timezone.utc),
            )
        )
        await session.commit()
    mails.blocked = set(EmailPriority)

    response = await _corregir(client, headers)

    assert response.json() == {"email": BIEN, "mail_sent": False}
    async with session_factory() as session:
        cuenta = (await session.execute(select(UserModel))).scalar_one()
        pendientes = await SqlAlchemyUserRepository(session).list_unconfirmed_never_mailed(
            max_failed_attempts=3, limit=10
        )
    # Los tres rechazos eran de la otra dirección: no cuentan contra ésta.
    assert cuenta.confirmation_failed_attempts < 3
    assert [u.email for u in pendientes] == [BIEN]

