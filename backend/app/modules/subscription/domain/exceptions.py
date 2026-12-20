"""Excepciones del dominio de suscripción (ADR-0005 Fase 1, ADR-0022)."""


class SubscriptionError(Exception):
    """Excepción base del módulo subscription."""


class UnknownPlanError(SubscriptionError):
    """El código de plan pedido no existe en la configuración (`plans.PLANS`)."""

    def __init__(self, plan_code: str) -> None:
        self.plan_code = plan_code
        super().__init__(f"El plan '{plan_code}' no existe")


class InvalidPaymentCommitmentError(SubscriptionError):
    """El precio del compromiso de pago tiene que ser un entero mayor a cero."""

    def __init__(self) -> None:
        super().__init__("El precio mensual tiene que ser un monto en pesos mayor a cero")


class PublishingNotAllowedError(SubscriptionError):
    """Base de lo que impide publicar por el plan. La API de `shift` la mapea
    a 402 Payment Required."""


class PlanLimitExceededError(PublishingNotAllowedError):
    """El comercio ya alcanzó el tope de turnos de su plan (completados, ADR-0048) en el
    período actual — la palanca de valor del abono (ver ADR-0005)."""

    def __init__(self, max_turnos_mes: int) -> None:
        self.max_turnos_mes = max_turnos_mes
        super().__init__(
            f"En este período de tu plan ya se completaron {max_turnos_mes} turnos, "
            "el tope del plan. Para seguir publicando, mejorá tu plan o esperá "
            "al período que viene."
        )


class SubscriptionNotActiveError(PublishingNotAllowedError):
    """Con el cobro real exigido, el comercio no tiene un mes pago vigente
    (nunca pagó, venció o se arrepintió). ADR-0022."""

    def __init__(self) -> None:
        super().__init__(
            "Tu plan no está activo. Pagá el mes desde Mi plan para volver a publicar turnos."
        )


class BillingDisabledError(SubscriptionError):
    """La acción sólo existe con el cobro real prendido (baja, arrepentimiento)."""

    def __init__(self) -> None:
        super().__init__("El cobro con Mercado Pago todavía no está activado.")


class NothingToCancelError(SubscriptionError):
    """Dar de baja sin un mes pago vigente."""

    def __init__(self) -> None:
        super().__init__("No tenés un plan pago activo para dar de baja.")


class WithdrawalNotAvailableError(SubscriptionError):
    """Arrepentimiento fuera de plazo o sin un primer pago que devolver."""

    def __init__(self) -> None:
        super().__init__(
            "El arrepentimiento es dentro de los 10 días corridos de tu primer pago. "
            "Si necesitás ayuda, escribinos a soporte."
        )


class BillingGatewayError(SubscriptionError):
    """Mercado Pago no respondió o devolvió un error."""

    def __init__(self, detail: str = "") -> None:
        super().__init__(
            "No pudimos conectar con Mercado Pago. Probá de nuevo en unos minutos."
        )
        self.detail = detail


class SubscriptionChangedError(SubscriptionError):
    """La suscripción cambió desde que se leyó (un pago, una baja, otra
    publicación entraron en el medio): no se guardó nada. El caso de uso
    vuelve a leer y a aplicar su regla sobre lo nuevo (CON-08)."""

    def __init__(self, subscription_id: str = "") -> None:
        self.subscription_id = subscription_id
        super().__init__("Tu plan cambió mientras tanto. Actualizá y volvé a intentar.")
