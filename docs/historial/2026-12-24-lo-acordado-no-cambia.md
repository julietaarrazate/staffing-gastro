# Lo acordado no cambia: el pago publicado sólo sube y un «sí» vale para lo que se vio (#960)

**Pedido:** Julieta (2026-12-24). Preguntó si un comercio puede cambiarle el pago, el
horario o el lugar a quien ya tomó un turno, cómo lo cuidan otras apps, y pidió «todo lo
que consideres que sea para la protección de ambos lados. Entonces, que no se pueda bajar
el precio»: si el comercio se equivocó, que rehaga el turno, sin que le descuente del plan.

**Qué cambió, para quien trabaja:**
- El pago de un turno publicado ya no puede bajar. Tampoco se pueden sacar las propinas ni
  la comida.
- Si tiene una invitación sin contestar y el comercio cambia el horario, le llega un aviso
  con lo nuevo y vuelve a tener tiempo para decidir.
- «Voy», «Confirmar» y «Puedo ir ya» valen para lo que tenía en pantalla. Si el comercio lo
  cambió en el medio, no queda confirmada: ve cómo quedó y decide de nuevo.
- «Te eligieron» dice el horario entero y cuánto paga, en el aviso y en el mail.

**Qué cambió, para el comercio:**
- Antes de publicar lee «Una vez publicado, el pago sólo puede subir».
- Si en «Editar turno» escribe un pago más bajo, aparece «Rehacer con $X»: cancela ése y
  deja uno igual, con el pago nuevo, listo para revisar y publicar. No le descuenta del plan
  ni le toca la reputación. No se ofrece si con ese horario el nuevo no se podría publicar:
  se quedaría sin ninguno. En un borrador el pago se cambia libremente.
- Con gente postulada o invitada, el puesto y el lugar no se cambian (la app no lo ofrecía;
  ahora tampoco lo acepta el servidor).

Con alguien elegido, confirmado o trabajando sigue sin poder editarse nada, como desde el
2026-11-26.

Técnico: `backend/app/modules/shift/domain/lo_acordado.py` (reglas y textos),
`Shift.ensure_offer_kept` y `ensure_es_lo_que_vio`, `ShiftService.update_shift` y
`confirm_assignment`, `InvitacionesMixin.aceptar_invitacion` y `_avisar_cambio_a_invitados`,
`ApplicationService.apply`; 409 `turno_cambio`. Frontend: `lib/lo-acordado.ts`,
`app/shifts/[id]/edit/page.tsx`, `components/worker/Invitaciones.tsx`, `app/my-shifts`,
`lib/applications.ts`. Sin migración. Una versión de la app anterior a ésta, que no manda lo
que la persona veía, se acepta igual que hasta ahora.

De paso, en «Editar turno»: lo que no se toca vuelve como vino (los campos no muestran
segundos ni centavos, y antes se perdían al guardar), y un turno cancelado ya no dice «Ya hay
una persona asignada»: ofrece duplicarlo.

La revisión de otro agente encontró cuatro cosas, corregidas acá con su prueba: un «Puedo ir ya»
guardado justo mientras el comercio cambiaba el horario quedaba comprometido con el nuevo; a
quien se postulaba en ese mismo instante no se le avisaba; «Rehacer» cancelaba aunque el
horario nuevo no se pudiera publicar; y si el turno se corría y volvía a acercarse mientras la
persona decidía, la pregunta mostraba la hora vieja.

**Sumado al final: los dos botones de la landing miden lo mismo de verdad** (Julieta, el mismo
día: «si no es así avisame y sumalo»). Lo había pedido en el #959 y en GitHub falló su prueba,
que ahí corría por primera vez: «Necesito personal» quedaba 2 px más ancho que «Quiero
trabajar» donde la letra se dibuja redondeada, y 4 px en cualquier equipo mientras la letra no
termina de cargar. El ancho mínimo pasó de 224 a 232 px (`landing/pase/Botones.tsx`); la prueba
no se tocó.

**Por qué así:** [ADR-0056](../adr/ADR-0056-lo-acordado-no-cambia.md). Cambia lo decidido el
2026-11-26 (bajar el pago con aviso). Se descartó dejar bajarlo si todavía no se postuló
nadie: no sabemos quién lo está leyendo, y rehacerlo cuesta lo mismo.

**Queda abierto:** «proponer un cambio» a quien ya confirmó, que la persona acepta o no.
Después de abrir, con su propia decisión (ya estaba en `../STATUS.md`).
