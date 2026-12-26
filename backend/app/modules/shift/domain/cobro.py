"""«¿Ya cobraste?»: lo que la persona dice del cobro de un turno terminado
(decisión de la dueña, 2026-11-27).

Oído no mueve plata: el comercio le paga a la persona por fuera. Hasta acá sólo
el comercio decía «pagado»; ahora la persona también puede decir si cobró. Es un
registro y un aviso, no una sanción: nada de esto cambia la reputación de nadie.

Reglas (la entidad `Shift` las aplica; acá, la parte de plazos y textos):

- Sólo sobre un turno terminado (cerrado o pagado) que le fue asignado.
- «Sí, cobré» vale siempre y es definitivo.
- «Todavía no cobré» se avisa una sola vez por turno. Si el comercio ya marcó
  «pagado» y la persona dice que no, vale en cualquier momento (hay dos
  versiones y alguien tiene que mirarlo). Si el comercio no marcó nada, recién
  desde `PLAZO_PARA_AVISAR_QUE_NO_COBRO` después de terminado el turno, para no
  alarmar por una demora normal. Después puede pasar a «Sí, cobré».

Sólo reglas y textos; sin imports de afuera del dominio."""

from datetime import datetime, timedelta, timezone

from app.core.tz import to_art

# Cuánto después del fin del turno se puede avisar «todavía no cobré» si el
# comercio no marcó el turno como pagado.
PLAZO_PARA_AVISAR_QUE_NO_COBRO = timedelta(hours=24)

# Reputación del comercio: cuánto después de que corre el plazo de pago
# (`Shift.payment_due_from`: el fin del turno o la resolución de un aviso de
# problema) un pago todavía cuenta como «a tiempo». No hay un plazo pactado en
# el dominio (el pago ocurre por fuera y sólo se autodeclara): 48 horas es un
# valor semilla conservador, ajustable con datos reales. Ver
# docs/reference/REPUTATION.md.
PLAZO_DE_PAGO_A_TIEMPO = timedelta(hours=48)

YA_CONFIRMASTE_EL_COBRO = (
    "Ya confirmaste que cobraste este turno. Si algo no está bien, escribinos "
    "desde Soporte."
)
TODAVIA_NO_TERMINO = "Este turno todavía no terminó."
TURNO_CANCELADO = "Este turno se canceló: no hay cobro que confirmar."
TURNO_NO_CUBIERTO = "Este turno venció sin cubrirse: no hay cobro que confirmar."


def puede_avisar_desde(end_at: datetime, paid_at: datetime | None) -> datetime:
    """Desde cuándo la persona puede avisar que no cobró: desde que el comercio
    marcó «pagado» (no antes: el turno puede cerrarse con el horario todavía por
    delante), o, si no marcó nada, `PLAZO_PARA_AVISAR_QUE_NO_COBRO` después del
    fin del turno."""
    if paid_at is not None:
        return paid_at
    return end_at + PLAZO_PARA_AVISAR_QUE_NO_COBRO


def aun_no_se_puede_avisar(desde: datetime) -> str:
    """Texto para la persona cuando todavía no puede avisar que no cobró."""
    momento = to_art(desde)
    return (
        "Todavía es pronto para avisar que no cobraste: lo podés hacer desde el "
        f"{momento:%d/%m} a las {momento:%H:%M}. Hasta entonces, coordiná el "
        "pago con el comercio por el chat."
    )


def _a_utc(momento: datetime) -> datetime:
    """Instante en UTC. Un datetime sin zona se toma como UTC (así lo devuelve
    SQLite y así lo guarda la base); uno con zona se convierte, no se le tira
    la zona."""
    if momento.tzinfo is None:
        return momento.replace(tzinfo=timezone.utc)
    return momento.astimezone(timezone.utc)


def ya_paso(desde: datetime, ahora: datetime) -> bool:
    """¿`ahora` es `desde` o después? Sin importar en qué zona vengan."""
    return _a_utc(ahora) >= _a_utc(desde)
