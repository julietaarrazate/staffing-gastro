"""Tope de firmas de subida por cuenta (fotos, CV y constancia del comercio):
por hora y por día, contadores independientes entre sí y entre cuentas."""

import pytest
from httpx import AsyncClient

from app.core.config import settings
from app.core.rate_limit import reset_all_rate_limiters
from app.modules.upload.api import routes as upload_routes
from tests.conftest import auth_headers

SIGN_IMAGE = "/api/v1/uploads/sign-image?kind=profile"
SIGN_CV = "/api/v1/uploads/sign-cv"
SIGN_DOC = "/api/v1/uploads/sign-business-document"


@pytest.fixture
def firmas_con_tope(monkeypatch):
    """Cloudinary configurado y los rate limits prendidos (apagados en conftest)."""
    monkeypatch.setattr(settings, "cloudinary_api_key", "test-api-key")
    monkeypatch.setattr(settings, "cloudinary_api_secret", "test-api-secret")
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    reset_all_rate_limiters()
    yield
    reset_all_rate_limiters()


def test_los_topes_declarados_son_los_acordados():
    r = upload_routes
    assert (r._sign_image_hourly_limit.max_attempts, r._sign_image_hourly_limit.window_seconds) == (
        6,
        3600,
    )
    assert (r._sign_image_daily_limit.max_attempts, r._sign_image_daily_limit.window_seconds) == (
        15,
        86400,
    )
    assert (
        r._sign_identity_hourly_limit.max_attempts,
        r._sign_identity_daily_limit.max_attempts,
    ) == (9, 18)
    assert (r._sign_cv_hourly_limit.max_attempts, r._sign_cv_daily_limit.max_attempts) == (3, 6)
    assert (
        r._sign_business_document_hourly_limit.max_attempts,
        r._sign_business_document_daily_limit.max_attempts,
    ) == (3, 6)


@pytest.mark.parametrize(
    ("role", "url", "limite_hora", "email"),
    [
        ("worker", SIGN_IMAGE, "_sign_image_hourly_limit", "w_tope_img@staffya.com"),
        ("worker", SIGN_CV, "_sign_cv_hourly_limit", "w_tope_cv@staffya.com"),
        ("employer", SIGN_DOC, "_sign_business_document_hourly_limit", "e_tope_doc@staffya.com"),
    ],
)
async def test_firma_por_debajo_del_tope_y_429_con_retry_after_al_pasarlo(
    client: AsyncClient, firmas_con_tope, monkeypatch, role, url, limite_hora, email
):
    monkeypatch.setattr(getattr(upload_routes, limite_hora), "max_attempts", 2)
    headers = await auth_headers(client, role, email)
    for _ in range(2):
        ok = await client.post(url, headers=headers)
        assert ok.status_code == 200
        assert ok.json()["signature"]
    frenado = await client.post(url, headers=headers)
    assert frenado.status_code == 429
    assert int(frenado.headers["Retry-After"]) >= 1


@pytest.mark.parametrize(
    ("role", "url", "limite_dia", "email"),
    [
        ("worker", SIGN_IMAGE, "_sign_image_daily_limit", "w_tope_img_d@staffya.com"),
        ("worker", SIGN_CV, "_sign_cv_daily_limit", "w_tope_cv_d@staffya.com"),
        ("employer", SIGN_DOC, "_sign_business_document_daily_limit", "e_tope_doc_d@staffya.com"),
    ],
)
async def test_el_tope_diario_tambien_frena(
    client: AsyncClient, firmas_con_tope, monkeypatch, role, url, limite_dia, email
):
    monkeypatch.setattr(getattr(upload_routes, limite_dia), "max_attempts", 1)
    headers = await auth_headers(client, role, email)
    assert (await client.post(url, headers=headers)).status_code == 200
    frenado = await client.post(url, headers=headers)
    assert frenado.status_code == 429
    assert "Retry-After" in frenado.headers


async def test_el_tope_es_por_cuenta(client: AsyncClient, firmas_con_tope, monkeypatch):
    monkeypatch.setattr(upload_routes._sign_cv_hourly_limit, "max_attempts", 1)
    a = await auth_headers(client, "worker", "w_tope_a@staffya.com")
    b = await auth_headers(client, "worker", "w_tope_b@staffya.com")
    assert (await client.post(SIGN_CV, headers=a)).status_code == 200
    assert (await client.post(SIGN_CV, headers=a)).status_code == 429
    assert (await client.post(SIGN_CV, headers=b)).status_code == 200


async def test_el_403_por_rol_no_consume_cupo(client: AsyncClient, firmas_con_tope, monkeypatch):
    monkeypatch.setattr(upload_routes._sign_image_hourly_limit, "max_attempts", 1)
    monkeypatch.setattr(upload_routes._sign_business_document_hourly_limit, "max_attempts", 1)
    worker = await auth_headers(client, "worker", "w_tope_403@staffya.com")
    for _ in range(3):
        assert (
            await client.post("/api/v1/uploads/sign-image?kind=cover", headers=worker)
        ).status_code == 403
        assert (await client.post(SIGN_DOC, headers=worker)).status_code == 403
    # El cupo de fotos sigue intacto para una firma permitida.
    assert (await client.post(SIGN_IMAGE, headers=worker)).status_code == 200


async def test_la_identidad_tiene_su_propio_contador(
    client: AsyncClient, firmas_con_tope, monkeypatch
):
    monkeypatch.setattr(upload_routes._sign_image_hourly_limit, "max_attempts", 1)
    monkeypatch.setattr(upload_routes._sign_identity_hourly_limit, "max_attempts", 1)
    worker = await auth_headers(client, "worker", "w_tope_ident@staffya.com")
    base = "/api/v1/uploads/sign-image?kind="
    assert (await client.post(base + "identity", headers=worker)).status_code == 200
    assert (await client.post(base + "identity", headers=worker)).status_code == 429
    # Agotada la identidad, la foto de perfil de la misma cuenta sigue firmando.
    assert (await client.post(base + "profile", headers=worker)).status_code == 200


async def test_perfil_y_portada_comparten_un_contador(
    client: AsyncClient, firmas_con_tope, monkeypatch
):
    monkeypatch.setattr(upload_routes._sign_image_hourly_limit, "max_attempts", 2)
    employer = await auth_headers(client, "employer", "e_tope_fotos@staffya.com")
    base = "/api/v1/uploads/sign-image?kind="
    assert (await client.post(base + "profile", headers=employer)).status_code == 200
    assert (await client.post(base + "cover", headers=employer)).status_code == 200
    assert (await client.post(base + "profile", headers=employer)).status_code == 429


async def test_fotos_cv_y_constancia_cuentan_por_separado(
    client: AsyncClient, firmas_con_tope, monkeypatch
):
    for nombre in (
        "_sign_image_hourly_limit",
        "_sign_cv_hourly_limit",
        "_sign_business_document_hourly_limit",
    ):
        monkeypatch.setattr(getattr(upload_routes, nombre), "max_attempts", 1)
    worker = await auth_headers(client, "worker", "w_tope_indep@staffya.com")
    assert (await client.post(SIGN_IMAGE, headers=worker)).status_code == 200
    assert (await client.post(SIGN_IMAGE, headers=worker)).status_code == 429
    # Agotadas las fotos, el CV de la misma cuenta sigue firmando.
    assert (await client.post(SIGN_CV, headers=worker)).status_code == 200
    assert (await client.post(SIGN_CV, headers=worker)).status_code == 429

    employer = await auth_headers(client, "employer", "e_tope_indep@staffya.com")
    assert (await client.post(SIGN_DOC, headers=employer)).status_code == 200
    assert (await client.post(SIGN_DOC, headers=employer)).status_code == 429
    # La constancia agotada no toca el contador de fotos del comercio.
    assert (await client.post(SIGN_IMAGE, headers=employer)).status_code == 200
