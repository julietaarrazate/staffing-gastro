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
- Una dirección que el proveedor rechace siempre ocupa un lugar de la pasada
  todos los días; con el volumen de la beta no molesta.
