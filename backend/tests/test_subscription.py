"""Tests del módulo subscription (Fase 1 ADR-0005: mensualidad al comercio).

Cubre: gating de capacidad por plan al publicar un turno (inicial tope 5
turnos completados, ADR-0048; básico más, pro ilimitado), `subscribe` con el feature-flag de cobro apagado
y encendido (`FakeBillingGateway`), config de planes y auth (401/404/403).
"""

import re
from decimal import Decimal
from pathlib import Path

import pytest
from httpx import AsyncClient

from app.core.config import settings
from app.main import app
from app.modules.subscription.api.dependencies import get_billing_gateway
from app.modules.subscription.domain.plans import list_plans
from app.modules.subscription.infrastructure.fake_billing_gateway import (
    FakeBillingGateway,
)
from tests._turno_completado import completar, trabajador
from tests.conftest import auth_headers

pytestmark = pytest.mark.asyncio


@pytest.fixture(autouse=True)
def _enforce_subscriptions():
    """El tope por plan está OFF por defecto (beta temprana publica libre);
    estos tests verifican el gating, así que lo encienden explícitamente."""
    previous = settings.subscriptions_enforced
    settings.subscriptions_enforced = True
    yield
    settings.subscriptions_enforced = previous


async def _employer_with_company(client: AsyncClient, email: str) -> dict:
    """Empleador con perfil de comercio (arranca en el plan `inicial`)."""
    headers = await auth_headers(client, "employer", email)
    await client.post(
        "/api/v1/companies/me/profile",
        headers=headers,
        json={"name": "Bar Palermo", "city": "Palermo"},
    )
    return headers


def _shift_payload(**overrides) -> dict:
    payload = {
        "position": "mozo",
        "quantity": 1,
        "start_at": "2026-06-28T20:00:00",
        "end_at": "2026-06-29T03:00:00",
        "pay_amount": "70000.00",
        "city": "Palermo",
    }
    payload.update(overrides)
    return payload


async def _publish_new_shift(client: AsyncClient, headers: dict, city: str):
    """Crea y publica un turno; devuelve la respuesta del POST publish (para
    inspeccionar status_code/body sin asumir éxito)."""
    created = await client.post(
        "/api/v1/shifts", headers=headers, json=_shift_payload(city=city)
    )
    assert created.status_code == 201
    shift_id = created.json()["id"]
    return await client.post(f"/api/v1/shifts/{shift_id}/publish", headers=headers)


# --- Gating de capacidad por plan --------------------------------------


async def _complete_shifts(client: AsyncClient, session_factory, headers: dict, n: int, tag: str):
    """Completa `n` turnos del comercio (ADR-0048: el uso del plan cuenta
    turnos completados con alguien, no publicados)."""
    _, worker_id = await trabajador(client, f"sub_w_{tag}@staffya.com")
    for _ in range(n):
        await completar(client, session_factory, headers, worker_id)


async def test_inicial_plan_publishes_until_five_completed_and_blocks_sixth(
    client: AsyncClient, session_factory
):
    headers = await _employer_with_company(client, "sub_inicial@staffya.com")

    # Publicar no gasta el plan: con cinco publicados se sigue publicando.
    for i in range(5):
        response = await _publish_new_shift(client, headers, f"Ini{i}")
        assert response.status_code == 200
        assert response.json()["status"] == "publicado"

    await _complete_shifts(client, session_factory, headers, 5, "ini")

    sixth = await _publish_new_shift(client, headers, "Ini5")
    assert sixth.status_code == 402
    assert "tope" in sixth.json()["detail"].lower()
    assert "5" in sixth.json()["detail"]

    subscription = await client.get("/api/v1/subscription", headers=headers)
    assert subscription.status_code == 200
    body = subscription.json()
    assert body["plan_code"] == "inicial"
    assert body["turnos_usados_mes"] == 5
    assert body["max_turnos_mes"] == 5


async def test_upgrading_to_basico_allows_more_publications(
    client: AsyncClient, session_factory
):
    headers = await _employer_with_company(client, "sub_upgrade@staffya.com")
    await _complete_shifts(client, session_factory, headers, 5, "up")

    blocked = await _publish_new_shift(client, headers, "Up5")
    assert blocked.status_code == 402

    upgraded = await client.post(
        "/api/v1/subscription/subscribe", headers=headers, json={"plan_code": "basico"}
    )
    assert upgraded.status_code == 200
    assert upgraded.json()["plan_code"] == "basico"
    assert upgraded.json()["status"] == "activa"
    assert upgraded.json()["checkout_url"] is None

    now_allowed = await _publish_new_shift(client, headers, "Up6")
    assert now_allowed.status_code == 200
    assert now_allowed.json()["status"] == "publicado"

    subscription = await client.get("/api/v1/subscription", headers=headers)
    body = subscription.json()
    assert body["plan_code"] == "basico"
    assert body["max_turnos_mes"] == 15
    # El cambio de plan resetea el contador, y publicar no suma.
    assert body["turnos_usados_mes"] == 0


async def test_pro_plan_is_never_blocked(client: AsyncClient, session_factory):
    headers = await _employer_with_company(client, "sub_pro@staffya.com")
    subscribed = await client.post(
        "/api/v1/subscription/subscribe", headers=headers, json={"plan_code": "pro"}
    )
    assert subscribed.status_code == 200

    await _complete_shifts(client, session_factory, headers, 6, "pro")
    response = await _publish_new_shift(client, headers, "Pro6")
    assert response.status_code == 200
    assert response.json()["status"] == "publicado"

    subscription = await client.get("/api/v1/subscription", headers=headers)
    body = subscription.json()
    assert body["max_turnos_mes"] is None
    assert body["turnos_usados_mes"] == 6


# --- Suscripción / plan --------------------------------------------------


async def test_new_company_defaults_to_inicial_plan(client: AsyncClient):
    headers = await _employer_with_company(client, "sub_default@staffya.com")
    response = await client.get("/api/v1/subscription", headers=headers)
    assert response.status_code == 200
    body = response.json()
    assert body["plan_code"] == "inicial"
    assert body["status"] == "activa"
    assert body["max_turnos_mes"] == 5
    assert body["turnos_usados_mes"] == 0
    assert Decimal(str(body["price_ars"])) == Decimal("9900")


async def test_get_subscription_exposes_limite_exigido(client: AsyncClient):
    """G11: la pantalla sabe si el tope se hace cumplir. Con el tope prendido
    es true; en la beta (apagado) es false aunque el plan tenga número, y el
    uso se sigue contando."""
    headers = await _employer_with_company(client, "sub_limite@staffya.com")
    prendido = await client.get("/api/v1/subscription", headers=headers)
    assert prendido.json()["limite_exigido"] is True

    settings.subscriptions_enforced = False  # el fixture autouse lo restaura
    apagado = await client.get("/api/v1/subscription", headers=headers)
    body = apagado.json()
    assert body["limite_exigido"] is False
    assert body["max_turnos_mes"] == 5


async def test_subscribe_with_flag_off_sets_plan_immediately(client: AsyncClient):
    """Sin credenciales de MP configuradas (flag apagado, default de test),
    `subscribe` setea el plan ya mismo: activa, período nuevo, sin checkout."""
    headers = await _employer_with_company(client, "sub_flagoff@staffya.com")
    response = await client.post(
        "/api/v1/subscription/subscribe", headers=headers, json={"plan_code": "basico"}
    )
    assert response.status_code == 200
    body = response.json()
    assert body == {"plan_code": "basico", "status": "activa", "checkout_url": None}

    subscription = await client.get("/api/v1/subscription", headers=headers)
    sub_body = subscription.json()
    assert sub_body["plan_code"] == "basico"
    assert Decimal(str(sub_body["price_ars"])) == Decimal("20000")


async def test_subscribe_with_flag_on_returns_pending_checkout(client: AsyncClient):
    """Con el feature-flag de cobro encendido (`FakeBillingGateway.enabled_
    =True`), `subscribe` no setea el plan todavía: devuelve el checkout
    "pendiente" de MP y espera la confirmación (webhook, fuera de esta fase)."""
    headers = await _employer_with_company(client, "sub_flagon@staffya.com")
    fake_gateway = FakeBillingGateway(enabled_=True)
    app.dependency_overrides[get_billing_gateway] = lambda: fake_gateway
    try:
        response = await client.post(
            "/api/v1/subscription/subscribe",
            headers=headers,
            json={"plan_code": "pro"},
        )
        assert response.status_code == 200
        body = response.json()
        assert body["plan_code"] == "pro"
        assert body["status"] == "pendiente"
        assert body["checkout_url"] is not None
        assert len(fake_gateway.created) == 1

        # El plan persistido NO cambió todavía (queda inicial hasta confirmar).
        subscription = await client.get("/api/v1/subscription", headers=headers)
        assert subscription.json()["plan_code"] == "inicial"
    finally:
        app.dependency_overrides.pop(get_billing_gateway, None)


async def test_subscribe_unknown_plan_rejected(client: AsyncClient):
    headers = await _employer_with_company(client, "sub_unknown@staffya.com")
    response = await client.post(
        "/api/v1/subscription/subscribe", headers=headers, json={"plan_code": "platino"}
    )
    assert response.status_code == 400


async def test_get_plans_returns_config(client: AsyncClient):
    headers = await _employer_with_company(client, "sub_plans@staffya.com")
    response = await client.get("/api/v1/subscription/plans", headers=headers)
    assert response.status_code == 200
    plans = response.json()["plans"]
    codes = [p["code"] for p in plans]
    assert codes == ["inicial", "basico", "pro"]  # orden ascendente de precio

    pro = next(p for p in plans if p["code"] == "pro")
    assert pro["max_turnos_mes"] is None
    assert Decimal(str(pro["price_ars"])) == Decimal("45000")
    assert len(pro["features"]) > 0


async def test_get_plans_public_needs_no_auth_and_matches_catalog(client: AsyncClient):
    """El catálogo público (para la landing, feedback de Julieta 2026-08-06) no
    pide sesión y devuelve la misma forma que `/plans` — son datos de config,
    nada por-comercio."""
    response = await client.get("/api/v1/subscription/plans/public")
    assert response.status_code == 200
    plans = response.json()["plans"]
    codes = [p["code"] for p in plans]
    assert codes == ["inicial", "basico", "pro"]  # orden ascendente de precio

    basico = next(p for p in plans if p["code"] == "basico")
    assert Decimal(str(basico["price_ars"])) == Decimal("20000")
    assert basico["max_turnos_mes"] == 15
    assert len(basico["features"]) > 0
    # Sólo lo que la app hace hoy: ni prioridad en el soporte ni turnos destacados.
    beneficios = " · ".join(f for p in plans for f in p["features"]).lower()
    assert "prioritari" not in beneficios
    assert "destacad" not in beneficios


async def test_la_web_ofrece_los_mismos_beneficios_que_el_servidor():
    """`landing/planes.ts` es la copia que se ve mientras la API no contesta. La
    misma comprobación está en `planes.test.ts`; acá corre también cuando sólo
    cambia el servidor."""
    web = Path(__file__).resolve().parents[2] / "frontend" / "components" / "landing" / "planes.ts"
    copia = re.findall(r"features: \[([^\]]*)\]", web.read_text(encoding="utf-8"))
    assert [re.findall(r'"([^"]+)"', c) for c in copia] == [list(p.features) for p in list_plans()]


# --- Auth -----------------------------------------------------------------


async def test_get_subscription_requires_auth(client: AsyncClient):
    response = await client.get("/api/v1/subscription")
    # `HTTPBearer(auto_error=True)` devuelve 403 sin header; con token
    # inválido/vencido el flujo de `get_current_user` sí da 401 (mismo criterio
    # laxo que `tests/test_identity.py::test_me_requires_auth`).
    assert response.status_code in (401, 403)


async def test_get_subscription_404_without_company_profile(client: AsyncClient):
    headers = await auth_headers(client, "employer", "sub_nocompany@staffya.com")
    response = await client.get("/api/v1/subscription", headers=headers)
    assert response.status_code == 404


async def test_worker_cannot_access_subscription(client: AsyncClient):
    headers = await auth_headers(client, "worker", "sub_worker@staffya.com")
    response = await client.get("/api/v1/subscription", headers=headers)
    assert response.status_code == 403
