# Los documentos que se suben y no se envían se borran solos al día (#993)

**Pedido:** Abril, 2026-12-29, siguiendo la auditoría antes de la beta (A6 y
N2): que las fotos de documento subidas y nunca enviadas no queden guardadas.

**Qué pasaba:** las fotos del DNI, la selfie y la constancia del comercio
suben al elegir el archivo, antes de «Enviar a revisión». Si la persona
cambiaba la foto o cerraba la pantalla, ese archivo quedaba guardado para
siempre. El programa que los borra se corría a mano.

**Qué cambió:**

- **El servidor anota cada subida de documento que firma** (tabla nueva
  `identity_pending_uploads`, migración 0092: el nombre del archivo, que
  elige él, la carpeta y la hora; sin dueño). La anotación se hace antes de
  entregar la firma.
- **Al enviar a revisión, deja de seguirlas.** Si pasan 24 horas sin
  enviarse, el planificador las manda a la cola de borrado que ya existía, y
  esa cola borra el archivo con sus reintentos.
- **Un envío con fotos vencidas se frena** (más de 23 horas, o archivos que
  ya se mandaron a borrar): la pantalla dice «Las fotos que subiste ya
  vencieron: se borran solas si pasa un día sin enviarlas. Subilas de nuevo»
  y vacía los casilleros. Antes, reenviar una foto ya borrada dejaba un
  envío que la administración no podía abrir.
- **La tarjeta lo avisa antes:** «Si las subís y no las enviás, se borran
  solas al día» (identidad) y lo mismo para la constancia.
- Se eligió anotar y no hacer correr solo el programa que lista las carpetas:
  ése, corriendo contra otra base con las mismas claves, borraría documentos
  de verificaciones pendientes. Detalle en el ADR-0021, «Actualización
  2026-12-29».

**Queda abierto:** el CV y las fotos de perfil, logo y portada que se suben
y no se guardan; y lo subido antes de este cambio, que se limpia corriendo
una vez más `scripts/privatize_identity_evidence.py` a mano.

Pruebas: `backend/tests/test_subidas_sin_enviar.py` (10) y
`frontend/components/worker/IdentityVerificationCard.test.tsx` (3 nuevas; dos
fallan con la tarjeta de antes).
