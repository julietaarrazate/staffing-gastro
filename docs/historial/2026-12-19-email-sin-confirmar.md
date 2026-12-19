# Email sin confirmar: se recuerda y se frena publicar y postularse, sin borrar cuentas

**Pedido:** la sesión no dijo si Abril o Julieta; completar. Hasta hoy una
cuenta con el email sin confirmar podía usar todo. La decisión: no se borra
ninguna cuenta; se le recuerda a la persona que confirme para poder usar la
app.

**Qué cambió:**

- **Lo que ve la persona.** Adentro de la app, trabajador y comercio ven una
  banda arriba mientras el email esté sin confirmar, con «Reenviar mail» (botón
  secundario: no compite con la acción en tomate de la pantalla). Sin confirmar
  se entra, se completa el perfil y se mira; al querer **publicar** (turno o
  evento) o **postularse**, en vez de un error sale un aviso «Confirmá tu
  email» con el mismo botón. A los 3 y a los 7 días le llega un mail de
  recordatorio, uno solo de cada uno, con un enlace nuevo.
- **Backend.** `User.email_confirmation_required`
  (`backend/app/modules/identity/domain/entities.py`) es la regla. La
  dependencia `require_confirmed_email` (`identity/api/dependencies.py`)
  responde 403 con `code: "email_not_confirmed"` y está puesta en
  `POST /shifts`, `POST /shifts/{id}/publish`, `POST /shifts/events`
  (`shift/api/routes.py`) y `POST /applications/shifts/{id}`
  (`application/api/routes.py`). Crear el borrador también se frena: el
  asistente de publicar crea y publica en el mismo paso, y así no queda un
  borrador huérfano. `/auth/me`, el ingreso y el alta devuelven
  `email_confirmation_required`.
- **Saber si el mail salió.** `EmailSender.send` ahora devuelve `True` sólo si
  el proveedor aceptó el mail (`notification/domain/email_sender.py` y sus
  cuatro adaptadores). Con eso `ConfirmationMailer`
  (`identity/application/email_confirmation.py`) anota en
  `users.confirmation_sent_at` la primera vez que la confirmación salió
  (migración `0073`, que también agrega `users.confirmation_reminders`).
- **Pasada diaria.** `identity/infrastructure/confirmation_followup_job.py`,
  enganchada al planificador que ya manda el mail de las 9:00 a la admin
  (`app/main.py`, una vez por día con `daily_notices`): reintenta la
  confirmación de quien nunca la recibió y manda los recordatorios. Máximo por
  pasada: `EMAIL_CONFIRMATION_FOLLOWUPS_PER_RUN` (20; tres cuartos para las
  confirmaciones pendientes, el resto para recordatorios).
- **Prioridad nueva en el tope de mails.** `EmailPriority.RECORDATORIO`, la más
  baja: `EMAIL_DAILY_LIMIT_RECORDATORIO` (30) y nunca por encima de «resto»
  (`notification/infrastructure/email_quota.py`). Con el día justo el
  recordatorio no sale, no queda anotado y se intenta al día siguiente; no le
  saca el lugar a «recuperar contraseña» ni a la confirmación inicial.
- **Frontend.** `components/EmailSinConfirmar.tsx` (banda y aviso, montado en
  `app/layout.tsx`), `lib/use-reenviar-mail.ts` (el reenvío de siempre,
  `POST /auth/resend-verification`, ahora compartido con
  `components/acceso/AvisoMail.tsx`), `isEmailNotConfirmed` y el aviso global
  en `lib/api.ts`, `refreshUser` en `lib/auth-context.tsx` (al confirmar o al
  volver a la pestaña se relee la cuenta y la banda se va sola). Las cinco
  pantallas donde se postula y las dos donde se publica no muestran además su
  error de siempre.
- **Pruebas.** `backend/tests/test_email_sin_confirmar.py`,
  `frontend/components/EmailSinConfirmar.test.tsx`,
  `frontend/e2e/email-sin-confirmar.spec.ts`. Dos pruebas viejas que usan un
  proveedor de mails de mentira y después publican se ajustaron sin aflojar la
  regla (`tests/test_shift.py` confirma el email; `tests/test_socket_vigencia.py`
  usa el caso «la confirmación no salió»). El contrato del frontend
  (`frontend/e2e/contrato/respuestas.json`) se regeneró con el campo nuevo.

**Por qué así:**

- **Nadie queda trabado por un problema nuestro.** El envío tiene un tope
  diario propio (100 mails por día en el plan gratis). El freno mira si el mail
  de confirmación salió alguna vez, no sólo si la cuenta está sin confirmar: si
  no salió por cupo, o el proveedor falló, o no hay proveedor configurado, la
  marca queda nula y la cuenta publica y se postula igual. Al día siguiente la
  pasada se lo manda, y recién desde ahí se le pide confirmar.
- **Cuentas que ya existían.** La migración deja la marca **nula** en todas a
  propósito: de esas cuentas no se sabe si el mail llegó a salir (antes no se
  anotaba). Nula quiere decir «no sabemos», y «no sabemos» no frena. La pasada
  les manda una confirmación nueva, de a pocas por día (las más viejas primero),
  y cada una queda frenada recién cuando la suya salió. Se descartó rellenar la
  marca con la fecha de alta: habría frenado de golpe, el día del deploy, a
  gente a la que quizás nunca le llegó nada.
- **Los recordatorios se cuentan desde que salió la confirmación**, no desde la
  fecha de alta. En el caso normal es lo mismo (sale en el alta). Para una
  cuenta vieja, o una que la recibió tarde, evita mandarle la confirmación hoy
  y un «último recordatorio» mañana. A quien se le pasó el de los 3 días por el
  cupo le llega sólo el de los 7: nunca dos seguidos.
- **Google.** Se comprobó en el código (`IdentityService.authenticate_google`):
  la cuenta nueva nace con `is_verified=True` y la que existía sin confirmar
  queda confirmada al entrar con Google. Hay prueba.
- **Sin baja automática.** Nada de esto borra ni desactiva cuentas; después del
  segundo recordatorio no pasa nada más.
- **El freno va en la API de identidad** (una dependencia, como el de los
  Términos) y no adentro de `shift` o `application`: esos módulos ya dependen
  de `identity.api.dependencies` para saber quién es la persona y no importan
  nada de identidad por dentro.

**Queda abierto:**

- «Reenviar mail» sale después de responder (para no revelar si un email tiene
  cuenta), así que ese camino no puede anotar que el mail salió. Sólo importa
  para una cuenta sin marca que lo pide a mano: la pasada del día siguiente le
  manda la confirmación otra vez (un mail de más, y ahí queda anotada).
- La banda no es pegajosa (igual que la de «Viendo como»): corre con el
  contenido. En las pantallas que ocupan el alto justo de la ventana suma su
  alto al desplazamiento.
- El panel de admin no muestra todavía si a una cuenta le salió la
  confirmación ni cuántos recordatorios recibió.

## Ajustes de la revisión (mismo día)

**Pedido:** del revisor del cambio, por encargo de quien coordina la sesión.

- **La pasada diaria ya no se atasca.** Antes traía siempre las 15 cuentas más
  viejas sin marca: si el proveedor rechazaba esas direcciones, al día
  siguiente salían las mismas 15 y las más nuevas nunca recibían el reintento.
  Ahora la migración `0073` (todavía no había salido a producción: se editó, no
  se agregó otra) suma `users.confirmation_failed_attempts` y
  `users.confirmation_last_attempt_at`. `list_unconfirmed_never_mailed` ordena
  por último intento (primero las nunca intentadas, después la de intento más
  viejo) y deja afuera a las que ya tienen 3 fallos
  (`MAX_CONFIRMATION_FAILED_ATTEMPTS`, en
  `identity/application/email_confirmation.py`).
- **Un día sin cupo no es un fallo de la dirección.** `EmailSender.send`
  devuelve `False` tanto si no había lugar como si el proveedor no aceptó el
  mail. Para distinguirlos el puerto tiene `has_room(prioridad)`, que mira el
  cupo sin gastarlo (`EmailDailyQuota.has_room`). Si una confirmación no sale y
  no queda lugar, la pasada corta las confirmaciones y no le anota nada a
  nadie; si había lugar, le anota el fallo a esa cuenta.
- **Los recordatorios no pagan los intentos fallidos.** El lugar que queda
  para recordatorios descuenta sólo las confirmaciones que salieron. Una
  pasada puede hacer entonces más intentos que el máximo
  (`EMAIL_CONFIRMATION_FOLLOWUPS_PER_RUN`), pero nunca más envíos efectivos.
- Pruebas nuevas en `backend/tests/test_email_sin_confirmar.py`: 15
  direcciones que siempre fallan no le sacan el lugar a la 16; tras 3 fallos
  no se reintenta y la cuenta sigue operando; un día sin cupo no cuenta como
  fallo; un intento fallido no le saca el lugar a un recordatorio; el tope
  real dice si queda lugar sin gastarlo.

**Riesgos aceptados:**

- **Recordatorio repetido si el proceso muere entre enviar y anotar**
  (`send_reminder` → `mark_confirmation_reminder`): la próxima pasada lo manda
  otra vez. Se deja así: un mail repetido es preferible a un recordatorio
  perdido (anotar antes de enviar lo perdería si el envío falla).
- **«Reenviar mail» no deja marca, por diseño:** responde antes de mandar para
  no revelar si el email tiene cuenta, así que no sabe si salió. La pasada del
  día siguiente lo recupera: le manda la confirmación otra vez y ahí queda
  anotada.
- **Tres fallos seguidos con cupo y se deja de insistir**, también si la culpa
  fue del proveedor caído tres mañanas seguidas y no de la dirección. Esa
  cuenta no queda frenada (nunca le salió el mail) y puede pedir «Reenviar
  mail»; no hay todavía una pantalla de admin que las liste.

## Nombre del titular fuera de la ficha pública del comercio (mismo día)

**Pedido:** decisión de producto aprobada por la dueña (la sesión no dijo si
Abril o Julieta; completar).

- **Regla.** La ficha pública del comercio muestra sólo el nombre del
  comercio. El nombre del titular de la cuenta lo ve el propio comercio, la
  admin y quien trabaja y está asignado o confirmado en un turno vigente de
  ese comercio.
- **Dónde viajaba.** En un solo lugar: `GET /companies/{id}`
  (`owner_full_name`), que se lo daba a cualquier sesión. Ahora
  `_sees_owner` (`backend/app/modules/company/api/routes.py`) decide, con
  `AssignedWorkerRelation` (`company/api/dependencies.py`, el espejo de
  `EmployerWorkerRelation` del perfil de quien trabaja). «Turno vigente» =
  ASIGNADO, CONFIRMADO, EN_CAMINO, CHECK_IN, TRABAJANDO o CHECK_OUT (ya salió
  pero el turno no se cerró ni se pagó). Postularse no alcanza; finalizado,
  pagado, cancelado o rechazado, tampoco. A quien no le corresponde el campo
  le llega nulo y ni se consulta el usuario.
- **Lo que se revisó y no cambió.** Detalle de turno, candidatos, postulantes,
  favoritos y reseñas no llevan el nombre del titular (sólo el del comercio, o
  el de quien trabaja). La lista de chats le muestra a quien trabaja el nombre
  del comercio. `/companies/me/profile` es del propio comercio.
- **Queda para decidir:** el aviso «Nuevo mensaje de …» de un mensaje de chat
  (`chat/application/services.py::_notify_recipient`) lleva el nombre de la
  cuenta que escribe; cuando escribe el comercio, es el del titular. Lo recibe
  sólo la persona asignada a ese turno (el chat no existe para nadie más),
  pero el chat sigue abierto hasta 30 días después del turno, así que ahí
  queda fuera de «turno vigente». No se tocó: cambiarlo por el nombre del comercio
  es una decisión de texto.
- **Frontend.** `app/companies/[id]/page.tsx` ya mostraba el renglón «A cargo
  de …» sólo si venía el dato; se dejó anotado por qué puede no venir.
- **Pruebas.** `backend/tests/test_titular_del_comercio.py` (sin sesión 401;
  quien trabaja sin turno, otro comercio y quien sólo se postuló no lo
  reciben; asignado y confirmado sí; el comercio y la admin sí; al rechazar o
  cancelarse el turno se pierde) y un caso en
  `frontend/e2e/fichas-suaves.spec.ts`. El contrato del frontend no cambió
  (sólo captura `/companies/me/profile`).

## Plazo de revisión de identidad: 48 horas hábiles (mismo día)

**Pedido:** decisión de producto aprobada por la dueña (completar quién).

- **Qué ve la persona.** Al enviar DNI y selfie, y el comercio su constancia,
  la tarjeta dice «La revisión tarda hasta 48 horas hábiles (de lunes a
  viernes)»; en revisión dice lo mismo (también en el aviso «Estamos
  revisando tu identidad» de «Mis turnos»). No se promete nada más: ni
  aprobación automática ni compensación. No es texto legal: no se tocaron
  `/terminos`, `/privacidad` ni la versión legal.
- **Una sola definición.** `REVIEW_BUSINESS_HOURS` en
  `backend/app/modules/verification/domain/review_deadline.py`. La API la manda
  en `review_business_hours` (`/identity/me`) y `plazoDeRevision`
  (`frontend/lib/identity.ts`) arma el texto con ese número (48 de respaldo
  donde la pantalla no tiene el estado de identidad a mano).
- **Cómo se cuenta.** Horas de lunes a viernes, hora de Argentina; sábado y
  domingo no cuentan. Viernes 15:00 → vence martes 15:00; un envío de fin de
  semana empieza a contar el lunes a las 0. **Simplificación: los feriados
  cuentan como hábiles.** `review_overdue_cutoff` es la inversa, para contar
  las vencidas en la base con una comparación.
- **Cola de la admin.** Cada ítem trae `review_due_at` y `overdue`, y la
  pantalla le pone «Vencida»; el resumen (`/identity/claims/pending/summary`)
  trae `overdue` y la pantalla dice «N vencidas»; el mail diario de las 9 dice
  cuántas pasaron el plazo. El orden de la cola no cambió.
- **Pruebas.** `backend/tests/test_plazo_de_revision.py` (el cálculo, la marca
  en la cola, el resumen, el aviso diario),
  `IdentityVerificationCard.test.tsx`, `IdentityReviewQueue.test.tsx` y casos
  en `e2e/perfil-suave.spec.ts`, `e2e/business-verification.spec.ts` y
  `e2e/verificacion-privada.spec.ts`.

## La banda rompía pruebas E2E que no la miraban (mismo día)

La primera corrida E2E completa de esta rama dio 9 fallos en pantallas de
escritorio, chat y soporte: sus sesiones salen del contrato
(`frontend/e2e/contrato/respuestas.json`), donde `auth_me_worker` y
`auth_me_employer` tenían `is_verified` en falso, así que aparecía la banda
«Falta confirmar tu email» (más alto de página, y «Reenviar mail» contaba como
un segundo botón «Enviar»). Arreglo: en
`backend/tests/test_contrato_frontend.py` esas dos cuentas confirman su email
antes de capturar `/auth/me` (`_confirmar_email`), como una cuenta de todos
los días. La banda sigue probada en `e2e/email-sin-confirmar.spec.ts`. En el
contrato cambió sólo ese campo (tres apariciones).
