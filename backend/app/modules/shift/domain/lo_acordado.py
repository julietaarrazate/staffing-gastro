"""Lo acordado no cambia por atrás (decisión de Julieta, 2026-12-24).

Dos reglas que cuidan a quien trabaja sin trabar al comercio:

1. **Lo publicado sólo puede mejorar.** El pago, las propinas y la comida son
   lo que la gente leyó para decidir, se haya postulado alguien o no. Si el
   comercio se equivocó, cancela el turno y publica otro: no le descuenta del
   plan (se suma al cerrarse un turno trabajado, ADR-0048) ni cuenta como
   cancelación tardía (nadie se había comprometido, ADR-0007).
2. **Un sí vale para lo que se vio.** «Voy», «Confirmar» y «Puedo ir ya»
   traen el horario y el pago que la persona tenía en pantalla. Si cambiaron en
   el medio, el turno no se toca: se le muestra cómo quedó y decide de nuevo.
   «Postularme» no los trae: no compromete, y después se confirma.

Con alguien elegido o confirmado no se edita nada (`Shift.is_editable`)."""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal

from app.modules.shift.domain.schedule import mismo_instante

PAGO_SOLO_SUBE = (
    "El pago de un turno publicado sólo puede subir. Si te equivocaste, cancelá "
    "este turno y publicá otro con el pago correcto: no te descuenta del plan."
)
LO_OFRECIDO_SE_CUMPLE = (
    "Las propinas y la comida que ofreciste no se pueden sacar de un turno "
    "publicado. Si te equivocaste, cancelalo y publicá otro: no te descuenta del plan."
)
CAMBIO_MIENTRAS_LO_MIRABA = (
    "El local cambió este turno mientras lo mirabas. Fijate cómo quedó antes de "
    "decir que vas."
)


def con_gente_no_se_cambia(que: str, *, postulados: bool) -> str:
    """`que`: «el puesto» o «el lugar»."""
    quienes = "postuladas" if postulados else "invitadas"
    return (
        f"Ya hay personas {quienes}: no se puede cambiar {que}. "
        "Cancelá este turno y publicá uno nuevo."
    )


@dataclass(frozen=True)
class LoQueVio:
    """El horario y el pago que la persona tenía en pantalla al decir que sí."""

    start_at: datetime
    end_at: datetime
    pay_amount: Decimal

    def sigue_en_pie(self, *, start_at: datetime, end_at: datetime, pay_amount: Decimal) -> bool:
        """Mismo horario y por lo menos el mismo pago: que suba no cambia un sí."""
        return (
            mismo_instante(self.start_at, start_at)
            and mismo_instante(self.end_at, end_at)
            and Decimal(pay_amount) >= Decimal(self.pay_amount)
        )
