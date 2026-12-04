# Publicar turno y Publicar evento en la compu, en tarjetas (ADR-0033)

**Pedido:** Julieta (2026-12-01) aprobó la maqueta B de Publicar
(`docs/design-system/propuestas/compu-tarjetas/publicar.png`): el formulario a la izquierda
en tarjetas y «Tu turno» al costado. Segunda y tercera pantalla de
[ADR-0033](../adr/ADR-0033-la-compu-en-tarjetas.md). Celular y tablet no cambian.

**Qué cambió:** desde 1024 px, `/shifts/new` y `/shifts/new-event` van sobre el lienzo, con el
encabezado en una fila (vuelta cuadrada de 44 px, el título y la bajada del paso a la
izquierda, y los pasos como pastillas numeradas a la derecha: el de ahora con el número
relleno y un anillo, los hechos con el tilde). «Publicar turno»: el `h1` es «Publicar turno»
y la pregunta del paso pasa a ser el título de la tarjeta del formulario; el paso 1 son dos
tarjetas («Describilo y lo completamos», con el cielo difuso, la pastilla «Asistente» y
«Completar» en vidrio; y «O elegí el puesto», con la pastilla de rubros y los puestos en 5
columnas) y los pasos 2 a 4 una tarjeta con el contenido de siempre. El pie (`Paso N de 4`
y el motivo si «Continuar» está apagado, y a la derecha el botón) va adentro de la última
tarjeta y es el único ámbar de la pantalla. A la derecha, «Tu turno» (4 columnas, pegada
arriba al bajar, sin contenedor con scroll ni márgenes negativos): la vista previa de
siempre y los renglones Puesto, Cuándo, Dónde y Pago (lo que falta dice «En el paso N»).
«Publicar evento»: dos tarjetas («Datos del evento» y «¿Qué necesitás?» con el pie y
«Publicar evento») y el «Resumen» en 4 columnas con los mismos renglones (cuándo, dónde, cada
puesto y el total en pagos). Código: `app/shifts/new/page.tsx` y `app/shifts/new-event/page.tsx`
(mismo JSX y mismo estado; `useEsCompu` sólo para el pie, el `h1`, la vuelta y el botón),
`components/ui/PasosTachados.tsx` (prop `pastillas`: la misma lista, con el número y el tilde
que sólo se ven desde `lg`) y `app/globals.css` («La compu en tarjetas»: `.pantalla-compu`,
`.cielo-compu`, `.hoja-tarjetas`, `.pasos-pastillas`, `.pie-compu`, `.renglones-compu`,
`.tarjeta-compu-pegada`). Tests: `e2e/compu-tarjetas-publicar.spec.ts` (nuevo, 1440, 1920 y
390) y los de Publicar que medían la hoja, el cielo o el contenedor pegado, actualizados con
«ADR-0033».

**Por qué así:** el asistente de 4 pasos tiene mucha lógica (borrador, idempotencia, dictado,
asistente), así que no se duplicó: el cielo y la hoja se vuelven encabezado y lienzo con CSS
(`.cielo-compu`, `.hoja-tarjetas`), piezas que sirven para las próximas pantallas que migren.
`.hoja-compu` ya existía (la hoja del marco de Chats), por eso la nueva se llama
`.hoja-tarjetas`. El `h1` y el pie cambian por `useEsCompu` y no con dos textos escondidos:
así hay un solo `h1` y un solo botón en el DOM (y los tests y los lectores de pantalla no ven
duplicados). De la maqueta no entraron «Quién lo ve» ni «En promedio, la primera postulación
llega en minutos» (no hay dato real), y el pie dice «Paso N de 4» y el motivo de siempre, no
una frase nueva.

**Queda abierto:** nada de esta pantalla. Los puestos siguen sin ícono (como en el celular).
