# Buscar con un evento: una tarjeta por puesto y una sola postulación

**Pedido:** Abril. En un evento, «3 mozos» se veían como tres tarjetas iguales y postularse a una
dejaba afuera de las otras dos.

**Qué cambió:** en «Buscar», los lugares iguales de un evento son una tarjeta («Evento · nombre»,
«3 lugares»); postularse vale para todos, la tarjeta queda con «Te postulaste» y «Retirar» los
retira todos. En «Mis turnos» → «Postulaciones» es una sola. Servidor:
`shift/domain/lugares_iguales.py`, `ApplicationService.apply`/`withdraw`, `ShiftService`
(confirmar, rechazar, reabrir, cancelar, elegir, invitar) y `equal_places_open` en
`GET /shifts/feed` y `GET /shifts/{id}`. Pantallas: `lib/lugares-iguales.ts`,
`components/worker/OportunidadFila.tsx`, `app/buscar/page.tsx`, `app/my-shifts/page.tsx`,
`app/feed/page.tsx`, `app/map/page.tsx`.
Sin migración.

**Por qué así:** [ADR-0064](../adr/ADR-0064-postularse-vale-para-los-lugares-iguales.md).

**Tras la revisión:** pedir el lugar que ya es suyo contesta «ya te habías postulado»; al reabrirse
un lugar no revive quien recibió la cancelación; las pantallas piden 100 postulaciones; en la compu
el tomate va en la primera tarjeta que ofrece «Postularme»; el Inicio agrupa y el Mapa saca los
iguales al postularse.

**Queda abierto:** «Ver más» en «Buscar» (la lista trae 50);
las métricas de administración cuentan una postulación por lugar (`TECH_DEBT.md`).
