"""Puertos de persistencia del módulo subscription.

`SubscriptionRepository` también se consume desde `shift` (cruce de módulo)
para el gating al publicar un turno — sólo este puerto de dominio se importa
desde ahí, nunca la capa de aplicación de `subscription` (ver
`ShiftService._ensure_publication_allowed` y `_register_plan_usage`).
"""

from abc import ABC, abstractmethod
from collections.abc import Awaitable, Callable
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from app.modules.subscription.domain.entities import Subscription, SubscriptionPayment
from app.modules.subscription.domain.exceptions import SubscriptionChangedError
from app.modules.subscription.domain.value_objects import SubscriptionStatus

# Cuántas veces un caso de uso relee y vuelve a aplicar su cambio si otro
# guardó la suscripción en el medio (CON-08). Hace falta que entren tres
# escrituras a la misma suscripción en la misma ventana de milisegundos para
# agotarlas.
SUBSCRIPTION_SAVE_ATTEMPTS = 3


class SubscriptionRepository(ABC):
    """Puerto de persistencia para Subscription (1:1 con Company)."""

    @abstractmethod
    async def add(self, subscription: Subscription) -> Subscription:
        """Persiste una nueva suscripción y la devuelve."""

    @abstractmethod
    async def update(self, subscription: Subscription) -> Subscription:
        """Guarda la suscripción sólo si en la base sigue como se leyó
        (`Subscription.persisted_state`) y la devuelve. Si otro la guardó en
        el medio, no escribe nada y levanta `SubscriptionChangedError`: para
        eso está `change_subscription`."""

    @abstractmethod
    async def get_by_company_id(self, company_id: UUID) -> Subscription | None:
        """Busca la suscripción de un comercio."""

    @abstractmethod
    async def register_completed_shift(
        self, company_id: UUID, now: datetime, cantidad: int = 1
    ) -> None:
        """Suma `cantidad` turnos completados (cerrados con alguien que los
        trabajó, ADR-0048) al contador del período, de una y en la base
        (`turnos_usados_mes + cantidad`), sin leer antes: cierres a la vez suman
        todos (CON-08). Si la ventana de uso ya venció, primero
        abre una nueva con el contador en cero, con la misma regla que
        `Subscription.roll_period_if_expired`."""

    @abstractmethod
    async def get_or_create(
        self,
        company_id: UUID,
        *,
        initial_status: SubscriptionStatus = SubscriptionStatus.ACTIVA,
    ) -> Subscription:
        """Devuelve la suscripción del comercio; si todavía no tiene una (primer
        acceso), la crea en el plan por defecto (`inicial`, ADR-0020) con
        `initial_status` (`pendiente` cuando el cobro real se exige, ADR-0022)."""

    @abstractmethod
    async def list_paid(self) -> list[Subscription]:
        """Suscripciones `activa` con `paid_until` (las que el chequeo de
        vencimiento tiene que mirar)."""

    @abstractmethod
    async def count_by_plan_and_status(
        self, *, exclude_company_emails: frozenset[str] = frozenset()
    ) -> list[tuple[str, str, int]]:
        """Conteo agregado `(plan_code, status, cantidad)` de las suscripciones
        que ya tienen fila (panel de admin, MRR), sin los comercios con esos
        emails (cuentas de prueba e invitadas)."""

    @abstractmethod
    async def set_chosen_plan(self, company_id: UUID, plan_code: str, at: datetime) -> bool:
        """Guarda el plan elegido al darse de alta sólo si todavía no hay uno
        (`UPDATE ... WHERE chosen_plan_code IS NULL`: la primera gana de verdad,
        aun con pedidos simultáneos). Devuelve si lo guardó. `update()` no
        escribe estas columnas."""

    @abstractmethod
    async def set_payment_commitment(
        self, company_id: UUID, plan_code: str, price_ars: Decimal, at: datetime
    ) -> None:
        """Escribe sólo las 3 columnas del compromiso de pago."""

    @abstractmethod
    async def clear_payment_commitment(self, company_id: UUID) -> None:
        """Borra sólo las 3 columnas del compromiso de pago."""

    @abstractmethod
    async def list_for_metrics(
        self, *, exclude_company_emails: frozenset[str] = frozenset()
    ) -> list[Subscription]:
        """Las suscripciones que ya tienen fila, sin las de los comercios con
        esos emails (cuentas de prueba e invitadas; medición de la beta, M6)."""

    @abstractmethod
    async def count_at_plan_limit(
        self,
        limits: dict[str, int],
        *,
        now: datetime,
        exclude_company_emails: frozenset[str] = frozenset(),
    ) -> int:
        """Cuenta comercios cuyo `turnos_usados_mes` (turnos completados,
        ADR-0048) ya alcanzó el tope de su
        plan, sólo con la ventana de uso vigente (auditoría 2026-08-15, F3)."""


class SubscriptionPaymentRepository(ABC):
    """Puerto de persistencia de los intentos de pago mensual."""

    @abstractmethod
    async def add(self, payment: SubscriptionPayment) -> SubscriptionPayment:
        """Persiste un intento nuevo."""

    @abstractmethod
    async def update(self, payment: SubscriptionPayment) -> SubscriptionPayment:
        """Guarda los cambios de un intento."""

    @abstractmethod
    async def get_by_id(self, payment_id: UUID) -> SubscriptionPayment | None:
        """Busca un intento por su id (el `external_reference`)."""

    @abstractmethod
    async def get_by_mp_payment_id(self, mp_payment_id: str) -> SubscriptionPayment | None:
        """Busca el intento al que ya se asoció un pago de Mercado Pago."""

    @abstractmethod
    async def try_approve(
        self, payment_id: UUID, *, mp_payment_id: str, approved_at: datetime
    ) -> bool:
        """Marca el intento `aprobado` sólo si todavía no lo estaba, en una
        sola sentencia. Devuelve False si otro webhook ganó la carrera: así un
        mismo pago nunca acredita dos meses."""

    @abstractmethod
    async def list_approved_by_company(self, company_id: UUID) -> list[SubscriptionPayment]:
        """Pagos aprobados o reembolsados del comercio, del más viejo al más
        nuevo (para el arrepentimiento)."""


async def change_subscription(
    subscriptions: SubscriptionRepository,
    load: Callable[[], Awaitable[Subscription]],
    change: Callable[[Subscription], object],
) -> Subscription:
    """Lee la suscripción, le aplica `change` (la regla del dominio) y la
    guarda. Si otro la guardó en el medio (un pago, una baja, otra
    publicación), vuelve a leer y a aplicar la regla sobre lo nuevo: el
    cambio de los dos queda, y la regla se evalúa con el estado real (p. ej.
    «Dar de baja» sobre un plan que ya venció levanta `NothingToCancelError`).
    Después de `SUBSCRIPTION_SAVE_ATTEMPTS` choques seguidos, el error sube.
    Lo usan los casos de uso de `subscription`; el contador de publicaciones
    no lo necesita (`register_completed_shift` suma en la base)."""
    for attempt in range(SUBSCRIPTION_SAVE_ATTEMPTS):
        subscription = await load()
        change(subscription)
        try:
            return await subscriptions.update(subscription)
        except SubscriptionChangedError:
            if attempt == SUBSCRIPTION_SAVE_ATTEMPTS - 1:
                raise
    raise AssertionError("inalcanzable")  # pragma: no cover
