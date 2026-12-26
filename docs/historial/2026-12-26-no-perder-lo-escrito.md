# No perder lo que uno escribe: editar turno, chats, Soporte, postulación que falla y el aviso del teléfono

**Pedido:** Julieta, auditoría antes de la beta, fase 1 («no perder lo que uno escribe»).
El 2026-12-26, después de pasar «hubo un problema» a producción, pidió seguir «con la
auditoría, sus hallazgos y arreglos». El plan de los cinco puntos estaba evaluado en su página
privada (`notas/pendientes.md`); la decisión que era suya (qué hace un aviso del teléfono
cuando hay algo escrito) quedó en manos de quien coordina: pregunta antes de salir.

**Qué cambió:**

- **Editar un turno.** Si falla al guardar (alguien se postuló mientras tanto, el turno
  cambió), la pantalla relee el turno y sólo pone al día los campos que la persona no tocó.
  Antes volvía todo a como estaba en el servidor y lo escrito se perdía.
- **Chat: lo que se escribe mientras sale un mensaje queda en el campo.** Antes, al llegar la
  respuesta del envío, el campo se vaciaba entero. Lo mismo en una consulta de Soporte, que
  además ya no pasa por el esqueleto de carga después de enviar ni cuando llega una respuesta.
- **Chat: leído sólo si se ve.** Un mensaje que llega con la conversación abierta se marca
  leído, como al entrar (antes quedaba «sin leer» para quien lo mandó y en la lista). Con la
  pestaña en segundo plano no se marca nada: se marca al volver, la misma regla que la
  campanita (`lib/avisos.tsx`).
- **Chat: ningún mensaje se pierde de vista.** La conversación se pide de a un pedido por vez
  y lo que trae el servidor se une con lo que llegó en vivo un instante antes o durante ese
  pedido (`lib/chat-al-dia.ts`), así dos mensajes seguidos no se pisan. Sólo eso se conserva:
  el hilo de un turno es el de la persona asignada hoy, y si el comercio eligió a otra, la
  charla con la anterior no queda debajo de la nueva. También se vuelve a pedir cuando el
  canal en vivo queda abierto por primera vez: un mensaje mandado entre la carga y esa
  apertura no se veía.
- **Lista de chats.** La conversación abierta no figura «sin leer», se entre por la fila, por
  un aviso o por un enlace.
- **Postulación que falla.** Las cinco pantallas desde las que alguien se postula (mapa,
  Inicio, Buscar, Guardados y el detalle del turno) dicen el motivo que mandó el servidor.
  Antes, cualquier 409 se leía como «Ya te habías postulado» y el turno desaparecía de la
  lista, también cuando sólo era un reintento que alcanzaba al primer pedido. El servidor
  ahora manda código (`ya_postulado`, `ya_tuvo_el_turno`) y las pantallas se guían por él
  (`falloDePostulacion` en `lib/applications.ts`); con un servidor anterior, por el texto.
- **Aviso del teléfono con la app abierta.** Tocarlo ya no recarga la app: el service worker
  le pide a la página que vaya sola (`components/AvisoDelTelefono.tsx`), y sólo recarga si la
  página no contesta en un segundo y medio. Si hay algo escrito sin enviar (chat, respuesta de
  Soporte, edición de un turno) y el aviso lleva a otra pantalla, pregunta: «Quedarme acá» o
  «Abrir el aviso».
- **Mis turnos.** Confirmar, «Llegué» o «Terminé» en un turno ya no borra la reseña a medio
  escribir de otro: la lista se pone al día sin desarmarse. Si esa puesta al día falla, lo
  dice (la acción ya salió bien y la tarjeta seguiría ofreciéndola).
- **Soporte.** Al cerrar una consulta con una respuesta a medio escribir, el cartel avisa que
  no se envía.

**Por qué así:**

- Las pantallas declaran que tienen algo escrito con `useAlgoSinEnviar` (`lib/sin-enviar.ts`)
  y sólo pregunta quien saca a la persona de la pantalla sin que ella lo haya pedido ahí (el
  aviso del teléfono). Tocar un enlace de la app es su decisión y no se frena.
- El `GET` de mensajes sigue siendo el que marca leído (`ChatService.list_messages`): no se
  agregó otro camino al servidor.
- El código de los dos 409 sigue el patrón de `puedo_ir_ya_requerido`
  ([ADR-0034](../adr/ADR-0034-carril-urgente.md)); los textos no cambiaron.

**Cómo se probó:** cada arreglo tiene una prueba que falla con el código de antes (se
comprobó volviendo atrás sólo el código). Los números de cada corrida están en el PR.

**Lo que encontró la revisión** (otro agente, buscando cómo romperlo):

- **Bloqueante, corregido.** La primera versión de «unir lo del servidor con lo que llegó en
  vivo» conservaba todo lo que había en pantalla. Si el comercio cambiaba de persona en un
  turno con el chat abierto, la charla con la anterior quedaba debajo de la nueva. Ahora sólo
  se conserva lo que entró por el canal en los cinco segundos anteriores al pedido o mientras
  viajaba.
- **Corregido.** En «Mis turnos», la puesta al día silenciosa se tragaba el error si fallaba
  después de una acción que había salido bien.
- **Corregido.** Quien mandaba «No», borraba y escribía «Nos vemos a las 8» mientras el
  primero viajaba se quedaba con «s vemos a las 8»: el campo empezaba igual que lo enviado.
  Ahora se sigue el campo tecla a tecla (`useLoEnviado`) y sólo se quita lo enviado si nunca
  dejó de estar al principio y lo que sigue está separado por un espacio o un salto.
- **Segunda pasada, corregido.** Al corregir lo anterior, «¿Ya cobraste?» había dejado de
  esperar la puesta al día de la lista (los botones se habilitaban con la tarjeta vieja); y
  esa puesta al día decía «al día» aunque no hubieran llegado las postulaciones.
- **Queda sabido, sin arreglar:** si alguien manda «No» y, mientras viaja, reemplaza todo el
  campo de una sola vez por un texto que empieza con «No » (con el espacio), se le quita ese
  principio. Hace falta pegar justo eso en ese instante.

Dos cosas más aparecieron al mirarlo andando y están corregidas: un pedido encolado salía con
la sesión de antes (en la compu el chat no cargaba) y el cartel del aviso sumaba un segundo
botón en tomate a la pantalla (ahora va en negro, [ADR-0039](../adr/ADR-0039-adentro-pase.md)).

**Lo que encontró el segundo repaso de esta parte** (un agente que leyó «la persona escribe
algo y lo pierde» y el chat): ocho hallazgos. Cuatro se arreglaron acá (los dos del chat, la
reseña de «Mis turnos» y el cierre de Soporte). Quedan anotados en la página privada, con su
fase: uno para antes de abrir («Publicar turno» puede retomar un borrador que ya se publicó
desde el Panel y pisarlo), el chat cerrado que ofrece el campo igual, la sugerencia de la IA
que pisa lo escrito en Soporte (administración) y el pedido del asistente que se pierde si
justo hay versión nueva.
