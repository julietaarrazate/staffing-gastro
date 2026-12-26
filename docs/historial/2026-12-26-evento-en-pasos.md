# «Publicar para un evento» en tres pasos

**Pedido:** Julieta (2026-12-26). La pantalla de evento era una planilla larga;
tiene que andar como «Publicar turno».

**Qué cambió:** `/shifts/new-event` tiene tres pasos.

- **Qué necesitás:** los puestos se eligen tocando, sin desplegable. Cada uno
  es un renglón con «−», «+» y el pago por persona. Tocar de nuevo un puesto
  suma una persona; «Otro grupo» abre un segundo renglón del mismo puesto (otro
  pago u otro horario). Al llegar a 25 personas el «+» se apaga y lo dice.
- **Cuándo y dónde:** inicio y fin del evento; debajo, una línea por puesto con
  «Otro horario», que abre sus campos cargados con el horario del evento; y el
  lugar (el del local, con «Cambiar»).
- **Publicar:** nombre, vestimenta, propinas, comida, urgente y la comanda con
  el total. Si lo cargó el asistente, el chequeo previo va en este paso.

Además: lo escrito se guarda en la pestaña (`frontend/lib/borrador-evento.ts`),
el paso va en `?paso=`, y el rechazo del servidor se muestra en el paso donde
se arregla. El pedido a `POST /shifts/events` no cambió. Piezas nuevas en
`frontend/components/evento/` y lógica en `frontend/lib/evento.ts`.

**Por qué así:** mismas piezas y mismo recorrido que «Publicar turno»
(`PasosTachados`, `lib/paso-url.ts`, tarjetas y costado en la compu). El pago
queda vacío porque la aplicación no tiene un pago sugerido por puesto.

**Después de la revisión (mismo cambio):**

- Un puesto con horario propio podía publicarse para otro día sin que se viera
  (el resumen mostraba sólo las horas). Ahora el horario propio se carga en el
  paso 2, el resumen y el chequeo dicen su día, y si no es un día del evento se
  avisa con palabras («Otro día que el evento: viernes 5»), sin bloquear.
- Con la sesión vencida, el borrador se volvía a guardar sin dueño y la misma
  cuenta lo perdía. Sin usuario ya no se guarda (`/shifts/new-event` y
  `/shifts/new`).
- Si no llega respuesta al publicar, se dice que no se sabe si se publicó, con
  enlace al Panel; el borrador lo recuerda, y «Empezar de nuevo» lo descarta con
  confirmación.

**Queda abierto:**

- El aviso no impide publicar dos veces: la clave de reintento se descarta a
  los 5 minutos (`lib/idempotency.ts`), también en «Publicar turno». El servidor
  la recuerda 24 h.
- Un 502 o 504 del proxy es una respuesta, así que muestra su mensaje y no el
  aviso de duda, aunque el evento pueda haberse creado.
- A 390 × 844, con tres puestos, los pasos 1 y 3 piden desplazar una vez.
