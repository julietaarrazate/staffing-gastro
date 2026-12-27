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

**Segunda revisión:**

- «No se sabe si se hizo» es una sola función (`noSeSabe`, en
  `lib/idempotency.ts`) para el evento y el turno: sin respuesta, 5xx, 408 y el
  409 «en curso». El 429, el 503 `server_busy` y los demás 4xx son un «no».
- La clave de reintento de publicar dura 23 horas (las demás acciones siguen en
  5 minutos). En el evento va atada al pedido: si cambia algo, sale otra. En el
  turno, el pedido de crear sin respuesta se repite igual, con su clave, y los
  cambios van después sobre ese mismo borrador.
- Un pedido del asistente ya no borra la marca de un intento sin respuesta.
- En el chequeo, un puesto con horario propio ofrece «Editar su horario».
- Se avisa también cuando el horario propio cae fuera del horario del evento el
  mismo día (evento que pasa la medianoche).
- El horario propio que nadie cambió se mueve con el del evento.
- El texto del tope habla de personas. El mensaje del servidor todavía dice
  «hasta 25 puestos en total» (`backend/app/modules/shift/api/schemas.py`).

**Tercera revisión:**

- En «Publicar turno», una clave que sólo contesta «en curso» durante más de 5
  minutos se suelta (`reservaColgada`): el servidor se cortó a mitad del pedido
  y la recordaría 24 h. El evento no la suelta.
- Si al publicar el borrador contesta que ya está publicado, se muestra la
  confirmación.
- En el evento, publicar algo distinto de lo que quedó sin respuesta pregunta
  antes: «¿Ya miraste tu Panel?».
- Una prueba del servidor fija la frase «en curso».
- La prueba de que otra cuenta no ve el borrador del evento
  (`e2e/sesion-vencida.spec.ts`) vuelve a ser firme: verlo una sola vez, en
  cualquier intento, la hace fallar, y no da por mirada la pantalla hasta que
  ésta buscó el borrador de esa cuenta (cuando saca el `?paso=`). Se comprobó
  simulando la fuga, también con una cuenta que tarda en cargar.

**Queda abierto:**

- Un pedido viejo cuyo horario ya pasó muestra «ya pasó» en el primer toque:
  límite conocido.

- Cambiar el pedido del evento y confirmar la pregunta puede crear otra tanda.
- A 390 × 844, con tres puestos, los pasos 1 y 3 piden desplazar una vez.
