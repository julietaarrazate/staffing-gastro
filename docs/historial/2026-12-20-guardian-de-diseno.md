# El guardián de diseño: un spec que recorre todas las pantallas (#926)

**Pedido:** Julieta (2026-12-20), tanda 5 de la recorrida previa a la beta: un guardián automático
que falle si un PR rompe una regla de diseño.

**Qué cambió:** `frontend/e2e/guardian-diseno.spec.ts` (tabla `PANTALLAS`, 47 pantallas × claro y
oscuro × 390 y 1280 px = 188 casos) con cuatro chequeos por visita: una sola acción en tomate,
contraste (axe-core, `color-contrast`), desborde y errores de la app. Datos en
`frontend/e2e/guardian-mocks.ts` (respuestas reales de `e2e/contrato` más las que el contrato no
trae). `@axe-core/playwright` como devDependency. Guía: `docs/reference/GUARDIAN_DISENO.md`.

Lo que encontró y se arregló: el rótulo «Soporte» de la burbuja ajena del hilo de soporte tenía
4,07:1 sobre el gris de la burbuja (`globals.css`, `.burbuja-ajena` ahora usa `--color-ink-soft`
para ese rótulo). Decisiones: el «+» de la barra no cuenta como tomate de la pantalla (ya era la
convención de los specs de área); la decoración `aria-hidden` queda fuera del contraste.

**Por qué así:** una sola capa de mocks sobre el contrato real, y una línea por pantalla, para que
agregar pantallas no cueste y no se pueda olvidar.

**Queda abierto:** `/turno/[id]` con datos de servidor sigue en su spec; el guardián no mide
estados vacíos ni de error.
