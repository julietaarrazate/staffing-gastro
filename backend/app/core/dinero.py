"""Montos para que los lea una persona."""

from decimal import Decimal


def pesos(monto: Decimal | float) -> str:
    """«$15.000»: peso entero, con punto de miles."""
    return f"${monto:,.0f}".replace(",", ".")
