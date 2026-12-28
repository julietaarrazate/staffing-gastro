# Dos avisos a la administración ya no quedan por dados si el mail no salió (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Lo encontró el repaso de tareas de fondo de ese día (hallazgo T1 de la lista privada).

**Qué pasaba:** el aviso de cupos (Neon, Cloudinary, Gemini) y el resumen diario de identidades
que esperan revisión anotaban «ya avisé» antes de mandar el mail y no miraban si había salido.
Si justo ese mail fallaba (proveedor caído, cupo de mails del día gastado), nadie se enteraba:
el de cupos vale todo el mes, y el de identidades se volvía a intentar recién al día siguiente.

**Qué cambió:** los dos hacen lo que ya hacía el aviso de vencimientos
(`admin/infrastructure/expiration_notice.py`): si el mail no le llegó a ninguna administradora,
se saca la marca y se reintenta en una hora.

- `backend/app/modules/notification/infrastructure/quota_watch.py`: se sacan sólo las marcas
  que puso esa pasada (si el aviso del 80 % ya había salido y falla el del 95 %, se reintenta
  ese solo).
- `backend/app/modules/verification/infrastructure/queue_digest.py`.
- En los dos: dentro de esa hora no se vuelve a probar aunque el reloj pase (pasa seguido
  cuando hay movimiento y cada intento es una espera al proveedor), y sin proveedor de mails
  configurado la marca queda como antes (no se reintenta sin fin). Un reinicio del servidor
  después del fallo no pierde el reintento: la marca ya no está en la base.
- **Tope de 3 intentos fallidos por día** (`notification/infrastructure/notice_retry.py`, nuevo).
  Cada intento que llega al proveedor ocupa un lugar del cupo diario de mails aunque falle, y
  hay fallos que no se arreglan solos (una dirección de administradora mal escrita, el
  remitente mal configurado): sin tope, un aviso que no puede salir se comería el cupo de las
  confirmaciones y las bienvenidas. Los intentos se anotan en `daily_notices`
  (`cupo:fallo:N`, `cola_de_identidad:fallo:N`) para que el tope valga entre reinicios. Al
  tercero, el de cupos sigue al día siguiente y el de identidades sale con el de mañana.

**Pruebas:** `backend/tests/test_avisos_de_cupo.py` (3 fallaban con el código de antes) y
`backend/tests/test_cola_de_identidad.py` (2 fallaban); las otras cuidan que no se pase de
largo: con que le llegue a una sola administradora el aviso queda dado, sin proveedor no hay
reintentos, y tras tres fallos en el día no se insiste hasta el siguiente, tampoco después de
un reinicio.

**Queda abierto:**

- El seguimiento de la confirmación del mail (`identity/infrastructure/confirmation_followup_job.py`)
  no se tocó: corta el día a propósito cuando no hay cupo y sigue al día siguiente, y lo que no
  salió queda anotado por cuenta. Va con la decisión del cupo de mails (T3).
- El aviso de vencimientos (`admin/infrastructure/expiration_notice.py`) reintenta en cada
  pasada del reloj y sin tope por día: con un fallo que no se arregla solo gastaría cupo de
  mails. Le falta la espera y el tope que se agregaron acá.
- La espera de una hora y el tope de 3 intentos del aviso de cupos son uno solo para todos los
  servicios: si falla el de uno y a los minutos otro cruza su umbral, ese espera hasta que se
  cumpla la hora; y si el de uno gastó los 3 intentos del día, el de otro sale recién al día
  siguiente aunque el proveedor ya ande. Contar por servicio sube el techo de gasto.
- En un cambio de versión, si el servidor anterior estaba mandando el mail y falla, el nuevo
  puede no reintentar hasta reiniciarse (cupos) o hasta el día siguiente (identidades). Es una
  ventana angosta y no es peor que antes.
- Si la base falla justo al sacar la marca, ese aviso se pierde como antes (queda el error en
  el registro).
