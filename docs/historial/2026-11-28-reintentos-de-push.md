# Reintentos de Web Push ante fallos pasajeros

**Pedido:** Julieta, después de comparar Oído con una guía de diseño de
sistemas (escalado, caché, bases, datos, picos de tráfico). Del diagnóstico
eligió dos cosas: que un push que falla por un error pasajero se reintente, y
corregir un comentario viejo.

**Qué cambió:** el aviso push («turno cerca tuyo», asignación, chat) ya no se
pierde si el servicio de push del celular (FCM, Mozilla, Apple) tarda o da
un error pasajero: se reintenta hasta dos veces.
`backend/app/modules/notification/infrastructure/webpush_sender.py`
reintenta solo ante un timeout o un error de conexión, o ante un 429, 500,
502, 503 o 504. Hace como mucho 3 intentos, con esperas de 1 s y 2 s (con
jitter de ×0,5 a ×1,5), y respeta el `Retry-After` de un 429 si pide 5 s o
menos. 404/410 siguen purgando la suscripción, y cualquier otro error falla
sin reintentar (también un `SSLError`: es un `ConnectionError` para
`requests`, pero no se arregla solo). Cada envío lleva un `tag` propio
(`staffya-<uuid>`), igual en sus reintentos. Si el proveedor sí entregó pero
respondió con un error, el celular reemplaza el aviso en silencio en vez de
mostrarlo dos veces (`frontend/public/sw.js` ya usaba `data.tag`). El puerto
`PushSender` no cambió y `send` sigue sin lanzar.
Hay tests nuevos en `backend/tests/test_push.py`. El comentario de
`backend/app/core/idempotency.py` decía «no hay scheduler en este repo».
Ahora dice que el scheduler existe y por qué la limpieza de claves sigue siendo
perezosa.

**Por qué así:** es el arreglo chico que cubre el caso que más duele: un
aviso de turno urgente que se pierde por un 503 de un segundo. Se descartó,
por ahora, una cola durable (una tabla de pendientes en Postgres que el
scheduler vacíe): suma una migración y un paso más del scheduler, y todavía no
hay datos de cuántos push se pierden. No se reintentan los 4xx porque no
se arreglan solos. El apagado (`push_tasks.shutdown_pending_pushes`, 10 s) no
cambió. Un push que esté esperando para reintentar en ese momento se cancela
y queda en el log, como antes.

**El diagnóstico, en una línea por tema:** escalado 🟠 (un solo servidor en
el plan gratis de Render, que se duerme y frena el scheduler); caché 🟢 (casi
no hay, y está bien: base a ~2 ms y datos que tienen que estar al día);
base 🟢 (índices comentados, bloqueo optimista del turno, ADR-0016); escalar
datos ⚪ (todavía no hace falta); picos 🟢/🟠 (`Idempotency-Key`, timeouts y
429 con `Retry-After`, pero sin cola durable). Para pasar a dos servidores
habría que llevar a Redis el WebSocket y el límite de pedidos, y que el scheduler
corra en una sola instancia. No es para ahora: el siguiente paso es agrandar la
máquina.

**Queda abierto:** pasar Render a Starter (ya estaba en `../STATUS.md`; se
agregó que hay que cambiar también `plan:` en `render.yaml`), ensayar el
restore de Neon y medir los números reales (los dos en `../STATUS.md`). La
cola durable de avisos, solo si los logs muestran pérdidas
(`WebPushSender: … se rinde`).
