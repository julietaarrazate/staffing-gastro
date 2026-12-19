"""El plan del comercio en la exportación de datos y en la baja de una
cuenta (2026-12-19).

Baja: se borra la suscripción (el plan, el plan elegido al darse de alta y
el compromiso de pago). No hay nada que cancelar en Mercado Pago: cada mes
se paga con un Checkout Pro suelto, sin débito automático (ADR-0022), así
que sin cuenta no hay próximo cobro. Los pagos ya hechos quedan: son el
registro contable del cobro, y no llevan ningún dato de la persona (el
monto, la fecha y el número de operación, atados a un comercio que ya no
dice de quién era).
"""

from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.company.infrastructure.models import CompanyProfileModel
from app.modules.identity.application.account_data import (
    AccountDataEraser,
    AccountDataSection,
    iso,
)
from app.modules.identity.domain.entities import User
from app.modules.subscription.infrastructure.models import (
    SubscriptionModel,
    SubscriptionPaymentModel,
)


def _company_id_of(user: User):
    return (
        select(CompanyProfileModel.id)
        .where(CompanyProfileModel.user_id == user.id)
        .scalar_subquery()
    )


class SubscriptionAccountData(AccountDataSection, AccountDataEraser):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def export(self, user: User) -> dict[str, Any]:
        document: dict[str, Any] = {}
        s = (
            await self._session.execute(
                select(SubscriptionModel).where(
                    SubscriptionModel.company_id == _company_id_of(user)
                )
            )
        ).scalars().first()
        if s is not None:
            document["plan"] = {
                "plan": s.plan_code,
                "estado": s.status,
                "periodo_desde": iso(s.period_start),
                "periodo_hasta": iso(s.period_end),
                "turnos_usados_en_el_periodo": s.turnos_usados_mes,
                "pago_hasta": iso(s.paid_until),
                "se_renueva": s.renews,
                "plan_elegido_al_darte_de_alta": s.chosen_plan_code,
                "plan_elegido_el": iso(s.chosen_plan_at),
                "compromiso_de_pago_el": iso(s.payment_commitment_at),
                "compromiso_de_pago_plan": s.payment_commitment_plan_code,
                "compromiso_de_pago_precio": (
                    str(s.payment_commitment_price_ars)
                    if s.payment_commitment_price_ars is not None
                    else None
                ),
            }
        payments = (
            await self._session.execute(
                select(SubscriptionPaymentModel)
                .where(SubscriptionPaymentModel.company_id == _company_id_of(user))
                .order_by(SubscriptionPaymentModel.created_at)
            )
        ).scalars().all()
        if payments:
            document["pagos_del_plan"] = [
                {
                    "plan": p.plan_code,
                    "monto": str(p.amount_ars),
                    "moneda": p.currency,
                    "estado": p.status,
                    "aprobado_el": iso(p.approved_at),
                    "devuelto_el": iso(p.refunded_at),
                    "fecha": iso(p.created_at),
                }
                for p in payments
            ]
        return document

    async def erase(self, user: User) -> None:
        await self._session.execute(
            delete(SubscriptionModel)
            .where(SubscriptionModel.company_id == _company_id_of(user))
            .execution_options(synchronize_session=False)
        )
