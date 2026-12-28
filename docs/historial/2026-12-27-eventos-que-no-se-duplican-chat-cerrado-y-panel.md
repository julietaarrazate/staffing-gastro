# Un evento no se duplica, el chat avisa que cerró, el Panel no espera de más, quién puede administrar y registros con sus datos (#982)

**Pedido:** Abril (2026-12-27), siguiendo la lista de arreglos de la auditoría antes de la beta
(«que un turno no confunda ni trabe a nadie»). Es el segundo PR del día.

**Qué cambió:**

- **Un evento no se publica dos veces si el envío falla a medio camino.** Al publicar un evento
  los puestos se guardan y después pasan otras cosas (se releen, se anota en la reputación del
  comercio cuántos eventos publicó). Si algo de eso fallaba, la pantalla mostraba un error, el
  comercio tocaba «Publicar evento» de nuevo y quedaban los puestos repetidos. Ahora el segundo intento contesta «Ese evento ya quedó publicado. Miralo en tu Panel
  antes de publicarlo de nuevo.» y no crea nada (`IdempotencyRecorder.retener`,
  `backend/app/core/idempotency.py`; `create_event`, `backend/app/modules/shift/`).
- **El chat dice que está cerrado al abrirlo**, no después de escribir y tocar «Enviar»
  (`GET /chats/{shift_id}/estado`, `backend/app/modules/chat/`; `frontend/app/chats/[shiftId]/page.tsx`).
  Y si se cierra justo mientras alguien escribe, lo escrito queda a la vista con «Copiar» en
  lugar de perderse.
- **En el Panel, los botones no quedan apagados si la lista tarda.** Después de «Cerrar turno»,
  «Ya llegó» y las demás acciones de un turno, la fila ya cambia con lo que respondió el servidor;
  a la lista se la espera 4 segundos y, si tarda más, sigue llegando de fondo. Cuando la acción
  falla, o al cancelar un evento entero, se sigue esperando a la lista: ahí la fila no tiene nada
  nuevo del servidor. Además el pedido de la lista
  tiene un tope de 30 segundos: antes podía esperar para siempre
  (`frontend/app/shifts/page.tsx`).
- **No se puede hacer administradora a una cuenta suspendida, de prueba o compartida**
  (`AdminService.promote_to_admin`, `backend/app/modules/admin/application/services.py`). La
  pantalla de la persona muestra el motivo. Ascender a quien ya administra no cambia nada.

- **Los registros del servidor en producción guardan sus datos, y cada error dice de qué versión
  es.** En producción se escribían en texto plano, que deja afuera los datos de cada evento
  (cuántas sesiones borró la limpieza, a quién se le avisó). Ahora en producción van siempre en
  JSON, cada línea lleva el commit desplegado (`version`) y Sentry recibe ese commit como versión
  (`RENDER_GIT_COMMIT`, que Render pone solo; `backend/app/core/observability.py`,
  `backend/app/core/config.py`).

**Por qué así:**

- **El evento sí, el turno suelto no.** El alta de un turno suelto guarda un borrador, y el
  asistente de «Publicar turno» lo retoma en el reintento. Si la clave quedara retenida, ese
  reintento quedaría trabado hasta que la clave venciera. El evento no tiene borrador: cada
  intento crea puestos.
- **El estado del chat usa la misma regla que el envío** (`_cerrado`), para que no puedan decir
  cosas distintas. No mira si la otra parte está suspendida: eso lo sigue contestando el envío.
- **Si la pregunta del estado falla, se deja escribir.** Un servidor de la versión anterior
  contesta 404; el envío sigue siendo quien decide.
- **El aviso de «ya quedó guardado» sale del guardado mismo** (`add_many` lo dispara apenas
  confirma la escritura, antes de releer los puestos). La revisión encontró que avisar después
  dejaba un hueco: si fallaba justo la relectura, el reintento publicaba otra tanda.
- **La guarda de toques del Panel sigue esperando a la lista**, porque evita el toque que cae
  sobre un botón recién cambiado. Sólo deja de esperar cuando la lista no llega.

**Pruebas:** cada arreglo tiene una que fallaba con el código de antes
(`backend/tests/test_idempotency.py`, `test_admin.py`, `test_abuso_entre_usuarios.py`,
`test_observability.py`;
`frontend/e2e/chats-suave.spec.ts`, `shifts-panel-doble-toque.spec.ts`).

**Queda abierto:**

- **Comprobar después del primer deploy** que Sentry muestre la versión y que los registros de
  Render salgan en JSON (si Render no pasara el commit, las dos cosas quedan como antes y nada
  se rompe).
- **Un corte todavía más angosto en el evento:** si la base confirma el guardado y la respuesta
  de esa confirmación se pierde, el servidor no sabe que quedó guardado y el reintento publica
  otra tanda. Lo encontró la segunda pasada de la revisión. Cerrarlo pide que los puestos lleven
  un identificador derivado de la clave del pedido, para que la base rechace el repetido.

- Postularse a un turno que ya empezó y elegir a alguien con el turno empezado: esperan una
  decisión de producto.
