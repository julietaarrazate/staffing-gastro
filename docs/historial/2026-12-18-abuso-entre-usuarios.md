# Frenos al abuso entre usuarios: topes por comercio, chat que se cierra y «Reportar»

**Pedido:** de quien retomó la revisión previa a la beta el 2026-12-18 (la sesión no dijo si
Abril o Julieta; completar): «seguí con la tanda 7». Es la tanda 7 de esa revisión.

**Qué cambió:**

- **Publicar y asignar tienen tope por comercio.** Publicar: 40 turnos por hora y 120 por día
  (un evento cuenta por puesto; uno grande entra entero si todavía no se llegó al tope).
  Asignar: 30 por hora y 100 por día. Cuenta lo que salió bien, no los intentos. Y **a la misma persona, 3 veces por día**: si
  rechaza y el comercio la vuelve a elegir, a la cuarta no. Pasado el tope responde «demasiados
  intentos» y no avisa a nadie. `backend/app/modules/shift/api/routes.py`
  (`_check_publish_limits`, `_check_assign_limits`).
- **El asunto del mail «Te eligieron» ya no lleva el nombre del comercio.** Ese nombre es texto
  libre de quien se registra y, en el asunto de un mail que sale del dominio de Oído, servía para
  hacerse pasar por Oído. Sigue adentro del mail. `shift/application/services.py`
  (`_send_acceptance_email`).
- **El chat de un turno se cierra** cuando el turno se cancela, queda sin cubrir, o pasaron 30
  días desde que terminó. Se puede seguir leyendo; no escribir (409). Antes cualquiera de las dos
  partes podía escribirle a la otra para siempre. `chat/application/services.py` (`chat_cerrado`).
- **«Reportar» en el chat:** un enlace discreto en el encabezado que abre Soporte con ese turno
  ya atado; el aviso de chat cerrado lleva al mismo lugar. `frontend/app/chats/[shiftId]/page.tsx`.

Pruebas: `backend/tests/test_abuso_entre_usuarios.py` y `frontend/e2e/chats-suave.spec.ts`.

**Por qué así:**

- **Asignar a quien no se postuló sigue permitido:** es «Buscar trabajadores», una función
  deliberada. El freno es la cantidad, no el camino.
- **Topes en memoria** (un solo proceso; un reinicio los pone en cero): frenan un abuso
  sostenido sin sumar consultas ni tablas. Son amplios para un local real.
- **30 días abierto después del turno:** ahí se arregla un «no cobré» o un dato que faltó.
  Después, Soporte.
- **Sin «bloquear» ni «silenciar»:** con el chat que se cierra y el reporte a Soporte (la admin
  puede suspender la cuenta) alcanza para la beta; queda anotado como posible mejora.

**Revisión de otro agente:** encontró que cualquier 409 al enviar un mensaje (también el de un
reintento en curso) sacaba el campo de escribir; ahora el cierre viaja con el código
`chat_cerrado`. También que un evento contaba como una sola publicación, que los intentos
fallidos gastaban el tope y que «Reportar» tomaba el estilo de la pastilla del turno en la
compu. Los cuatro, corregidos y con prueba.

**Queda afuera:** que el chat cerrado se vea cerrado al entrar (hoy se avisa al querer enviar).
