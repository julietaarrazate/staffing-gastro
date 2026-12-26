# ACCESO_MODERNO.md — Entrar con Google, notificaciones push y passkeys

> Spec del batch "Acceso moderno". Referencia de la operadora: *"Cuadra ya
> tiene Google, push y huella; Staffya no."* Entrega incremental en orden de
> prioridad. Este documento es la fuente de verdad de **qué se decidió y por
> qué** — no repite lo que ya está en el código, lo explica.

## Estado de la entrega

| Feature | Estado | PR |
|---|---|---|
| 1. Entrar con Google | ✅ Completo (backend + frontend + tests) | este PR |
| 2. Notificaciones push (Web Push) | ✅ Completo (backend + frontend + tests) | este PR |
| 3. Reingreso con huella/PIN (passkeys WebAuthn) | ⛔ No implementado — diseño abajo, fase siguiente | — |

No se llegó a Feature 3 con la calidad que requiere una superficie de
autenticación (ceremonias WebAuthn completas, almacenamiento de challenge,
tests con autenticador virtual). En vez de una implementación apurada, queda
diseñada en detalle más abajo para que la retome cualquier sesión — humana o
IA — sin tener que releer todo el código de Google/push primero.

## Feature 1 — Entrar con Google

### Qué se construyó

`POST /auth/google` recibe un **ID token** de Google Identity Services (GIS)
y:
1. Lo verifica acá, con las claves públicas de Google en memoria (firma,
   audience = nuestro `GOOGLE_CLIENT_ID`, emisor Google, vencimiento,
   `email_verified=true`). Hasta el 2026-12-18 le preguntaba a `tokeninfo`
   en cada ingreso; hoy ese endpoint es sólo el respaldo.
2. Si el email ya tiene cuenta → sesión normal (mismos tokens JWT propios que
   `/auth/login`, mismo contrato de respuesta). **Si esa cuenta nunca
   confirmó el email** (se registró con contraseña y no tocó el link), Google
   es la primera prueba de que el email es de quien entra: la cuenta se marca
   verificada, la contraseña anterior deja de servir y se cierran todas las
   sesiones (desde 2026-10-10; antes, quien hubiera creado la cuenta con un
   email ajeno la seguía compartiendo con la dueña; desde 2026-11-17 además se
   manda un mail de aviso a la dirección de la cuenta, best-effort, que explica
   qué pasó y cómo volver a tener contraseña). Si era la misma persona,
   recupera la contraseña con "Olvidé mi contraseña".
3. Si el email es nuevo y no se mandó `role` → responde
   `{"requires_role": true, "email", "full_name"}` (200): el frontend muestra
   "¿Buscás trabajo o buscás personal?" y reintenta el mismo `POST
   /auth/google` con el `id_token` (todavía vigente) + el rol elegido.
4. Si el email es nuevo y se mandó `role` → da de alta la cuenta
   (`is_verified=true`, Google ya certificó el email) y devuelve tokens.

Archivos clave: `backend/app/modules/identity/domain/google_verifier.py`
(puerto), `infrastructure/google_token_verifier.py` (adaptador real),
`application/services.py::IdentityService.authenticate_google`,
`api/routes.py::google_auth`. Frontend: `components/GoogleAuthButton.tsx`
(reutilizado en `/login` y `/register`), `lib/auth-context.tsx::loginWithGoogle`.

### Derivación de las decisiones

**ID token (GIS) en vez de authorization-code, a diferencia de Cuadra.**
Cuadra (`conciliacion-bancaria/backend/app/routers/google_auth.py`) usa el
flujo de redirect con `code` + intercambio server-side, que necesita
`GOOGLE_CLIENT_SECRET`. Google Identity Services (el botón moderno, `<script
src="https://accounts.google.com/gsi/client">`) entrega directamente un ID
token firmado al frontend, que el backend sólo tiene que **verificar**, no
canjear. Resultado: **no hace falta `GOOGLE_CLIENT_SECRET`** — un secreto
menos para cargar en Render, y el mismo flujo sirve para login y alta sin
diferenciar redirect vs. popup. Trade-off aceptado: GIS no funciona en
navegadores muy viejos sin JS de terceros habilitado — aceptable para una app
2026 con targeting mobile-first.

**Verificación vía `httpx` + endpoint `tokeninfo`, no la librería
`google-auth`.** El spec sugería "`google-auth` o validación JWT contra las
claves públicas — mirá qué usa Cuadra". Cuadra tampoco usa `google-auth`: usa
`requests` contra `tokeninfo`. Se siguió el mismo criterio que
`ResendEmailSender` ya documenta en este repo ("sin SDK nuevo por un único
endpoint simple"): `google-auth` suma ~5 paquetes transitivos (cachetools,
pyasn1, rsa, google-auth-httplib2...) para ganar, en la práctica, evitar un
round-trip HTTP por login — no se justifica al volumen de Staffya. Con
`httpx` (ya en el proyecto) alcanza. Si el volumen de logins crece mucho
(cientos/seg) y el round-trip a Google se vuelve un cuello de botella real,
ahí sí migrar a validación local de firma JWK cacheada — no antes (ADR
pendiente si llega ese día).

**Desde el 2026-12-18 la firma se valida acá** (`GoogleLocalVerifier`, en
`identity/infrastructure/google_token_verifier.py`). No hizo falta
`google-auth`: `pyjwt` y `cryptography` ya eran dependencias, y `PyJWKClient`
trae y guarda las claves. El motivo no fue el volumen sino la revisión previa
a la beta: Google documenta `tokeninfo` como de depuración y avisa que puede
limitar o fallar, y en una tanda grande de altas el botón de Google dependía
de eso. `tokeninfo` queda de respaldo sólo si las claves no se pueden traer.

**Cuentas Google sin contraseña local: una marca fija, no una columna
nullable** (desde el 2026-12-16,
[ADR-0040](../adr/ADR-0040-alta-con-sesion-y-tope-de-hashes.md); antes era
un hash de bcrypt de un secreto al azar). `UserModel.hashed_password` sigue
siendo `NOT NULL`: las cuentas creadas con Google, la invitada y la reclamada
guardan la constante `NO_PASSWORD_HASH` (`identity/domain/value_objects.py`),
que no es un hash. Así el alta con Google no paga un cálculo de bcrypt que
nadie iba a usar. La marca nunca se le pasa a bcrypt: `authenticate` la
detecta y hace el mismo trabajo que con un email inexistente (el hash de
relleno) antes de rechazar, así la respuesta no delata qué cuentas entran
sólo con Google. «Olvidé mi contraseña» la reemplaza por un hash de verdad.
Las cuentas de Google anteriores al cambio conservan su hash: no hay
migración.

**Selección de rol post-login, no un tercer valor en el registro.** El
`RegisterRequest`/`GoogleAuthRequest.role` ya excluye `admin`
(`RegisterableRole`, sin tocar). Un email nuevo sin rol no crea usuario
todavía — se devuelve `GoogleRoleRequired` (dataclass en `application/dtos.py`,
no una excepción: es un resultado válido del caso de uso, no un error) y el
alta ocurre recién en el segundo `POST /auth/google`. Se evita así un estado
intermedio de "usuario a medio crear" en la base.

### Tests

`backend/tests/test_google_auth.py` (7 casos): usuario nuevo sin rol (pide
rol, no crea cuenta), usuario nuevo con rol (crea cuenta verificada), usuario
existente (login normal, ignora `role` si se manda), token inválido (401),
email no verificado (401), `GOOGLE_CLIENT_ID` no configurado (503), y que una
cuenta Google no tiene contraseña local utilizable (login por contraseña con
cualquier valor → 401 limpio, no 500). No llaman a Google real: sobreescriben
la dependencia `get_google_verifier` con un `_FakeGoogleVerifier`.

### Variable de entorno nueva

| Var | Dónde | Nota |
|---|---|---|
| `GOOGLE_CLIENT_ID` | Backend (Render) | Client ID tipo "Web application" de console.cloud.google.com → APIs & Services → Credentials. **Sin client secret.** |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Frontend (Vercel) | Mismo Client ID, público (se inlinea en el bundle — normal en OAuth de browser). |

Sin ninguna de las dos: el botón "Continuar con Google" no se renderiza
(`GoogleAuthButton` devuelve `null`) y `POST /auth/google` responde 503 — no
rompe nada (mismo patrón "flag por ausencia" que `RESEND_API_KEY`/
`MERCADOPAGO_ACCESS_TOKEN` en este repo).

CSP (`frontend/next.config.ts`) se amplió con `accounts.google.com` en
`script-src`, `frame-src` y `connect-src` — sin esto el botón carga pero el
iframe de Google queda bloqueado por `default-src 'self'`.

## Feature 2 — Notificaciones push (Web Push)

### Qué se construyó

Tabla `push_subscriptions` (migración `0013`, verificada up/down contra
Postgres real — ver más abajo) con las suscripciones Web Push por
dispositivo/navegador de cada usuario. `POST /push/subscribe` (un
`endpoint`, una fila: queda a nombre de quien lo suscribe desde ese
navegador, ver "De quién es el push de un dispositivo") /
`DELETE /push/subscribe` gestionan el ciclo de vida, y
`POST /push/release` da de baja el dispositivo sin sesión (ver "Baja del
dispositivo"); `GET /push/public-key` expone la clave pública VAPID (o `null` si no está
configurada, sin autenticar — el frontend la necesita antes de decidir si
mostrar el toggle).

El envío en sí **no es un endpoint que alguien llame**: es un hook dentro de
`SqlAlchemyNotificationRepository.add()` — el único punto donde HOY se
crean **todas** las notificaciones in-app (shift, chat, review, application:
5 módulos distintos llaman a este mismo repositorio, ver
`grep -rn SqlAlchemyNotificationRepository app/modules/*/api/dependencies.py`).
Cada `Notification` que se persiste dispara, best-effort, un intento de push
a cada suscripción del usuario. Si el usuario no tiene ninguna, es un no-op
inmediato. Las suscripciones se buscan dentro del request, pero los envíos
salen **después de responder**, en una tarea de fondo
(`infrastructure/push_tasks.py`, desde 2026-10-23): el request ya no espera
al proveedor de push. Si el envío falla, se loguea y sigue; si el proveedor
devuelve 404/410 (endpoint dado de baja — el usuario desinstaló la PWA,
revocó el permiso), la suscripción se purga sola, con una sesión de base
propia porque la del request ya se cerró. Al apagar la app, el lifespan
espera hasta 10 s los envíos en curso y loguea los que no terminaron.

Cada aviso sale con vigencia (TTL) y urgencia según su tipo, definidas en un
solo lugar: `domain/push_policy.py::push_policy_for`. Turno nuevo o urgente
cerca: 30 min, urgencia alta (pasada media hora ya suele estar cubierto).
Lo que pide actuar sobre un turno o avisa un cambio en uno propio
(postulación, asignación, confirmación, rechazo, cancelación, no presentado,
salida, chat): 12 h, alta. Recordatorios de llegada y de salida y «va en
camino» (solo valen en el momento): 30 min, alta. Pagos, reseñas,
verificación, soporte y plan (y todo tipo sin regla): 24 h, normal. Sin
vigencia (TTL 0, el default de `pywebpush`) el servicio push descarta el aviso
si el celular no está conectado en ese instante. Un test recorre
`NotificationType`: un tipo nuevo obliga a decidir su regla.

Archivos clave: `domain/entities.py::PushSubscription`,
`domain/push_sender.py` (puerto), `infrastructure/webpush_sender.py`
(adaptador real, `pywebpush`), `infrastructure/null_push_sender.py` (flag por
ausencia), `infrastructure/repositories.py::_schedule_pushes` (el
hook) y `infrastructure/push_tasks.py` (las tareas de fondo). Frontend: `public/sw.js` (service worker mínimo), `lib/push.ts`
(helpers), `lib/push-prompt-context.tsx` (prompt de opt-in),
`components/PushToggle.tsx` (toggle en `/profile/settings`) y
`lib/auth-context.tsx` (registra y da de baja el dispositivo al abrir y
cerrar la sesión).

### De quién es el push de un dispositivo (2026-11-12)

**Regla: las notificaciones de un dispositivo son de la cuenta que tiene la
sesión abierta en ese dispositivo; sin sesión, el dispositivo no recibe
nada.** La suscripción (el `endpoint`) es del navegador, no de la persona.
Antes quedaba atada a quien la activó primero: en un navegador compartido, o
con dos cuentas en el mismo celular, el dispositivo seguía mostrando los
avisos de la cuenta anterior después de cerrar sesión, y la cuenta siguiente
veía el interruptor "Activadas" sin recibir nada.

- **Backend.** `POST /push/subscribe` con un `endpoint` que ya existe lo deja
  a nombre de quien lo manda, **si llega con las claves que ya estaban
  guardadas** (`PushSubscription.is_same_browser_as`, lo aplica
  `SqlAlchemyPushSubscriptionRepository.add`). Las claves son de la
  suscripción, no de la sesión: el mismo navegador manda siempre las mismas
  para su `endpoint`, entre quien entre. Para la misma cuenta es idempotente;
  si era de otra, se reasigna y la anterior deja de recibir en ese
  dispositivo. Con otras claves no se toca nada y la respuesta es la misma
  (201, no-disclosure): si no, alcanzaba con conocer el `endpoint` de otra
  persona para quedárselo y cortarle los avisos, lo mismo que la revisión de
  seguridad del 2026-10-20 cerró para la baja. Sigue habiendo una sola fila
  por `endpoint` (índice único de la migración `0013`: no hizo falta otra).
  Las dos bajas (`DELETE /push/subscribe` con sesión y `POST /push/release`
  sin sesión) borran sólo si la fila es de la cuenta que sale, así que una
  baja que llega tarde no le saca el dispositivo a **otra** cuenta que entró
  después. A la misma cuenta sí se lo sacaría; por eso el registro espera a
  la baja (ver "Al abrir la sesión").
- **Al abrir la sesión** (cualquier ingreso, o la sesión recuperada al abrir
  la app): si el navegador ya tiene una suscripción y el permiso está
  concedido, `claimPushForAccount` (`lib/push.ts`) la registra a nombre de la
  cuenta actual. No pide permiso, no instala el service worker ni crea una
  suscripción: sólo mira lo que ya hay. Se llama desde un solo lugar, un
  efecto de `AuthProvider`, una vez por sesión (no en cada renovación del
  access token). Por eso quien cierra sesión y vuelve a entrar en su celular
  recupera los avisos sin hacer nada, y el interruptor de Ajustes (que mira
  el navegador) dice la verdad. **El registro sale después de la baja de la
  sesión anterior**, si esa baja sigue en camino (el cierre no la espera):
  si llegara antes al servidor, la baja de la misma cuenta borraría la fila
  recién creada y Ajustes diría "Activadas" sin que llegue ningún aviso. La
  espera tiene un tope de 10 segundos (`CLAIM_WAITS_FOR_RELEASE_MS`), para
  que una baja colgada no deje el dispositivo a nombre de la cuenta que
  salió mientras otra ya está adentro. Si en esa espera la sesión se vuelve
  a cerrar, ese registro ya no se manda: llegaría después de su propia baja.
- **Al cerrar sesión:** `releasePushFromAccount` da de baja el dispositivo en
  el servidor para la cuenta que sale. Desde el 2026-11-18 no usa el token
  de la sesión: manda `POST /push/release` con la clave de la suscripción, y
  si no llega queda pendiente y se reintenta (ver "Baja del dispositivo").
  No se espera: el cierre sigue igual. También saca de la bandeja del
  sistema los avisos que el dispositivo ya había mostrado
  (`registration.getNotifications()` y `close()`), para que quien lo use
  después no siga leyendo su título y su texto. **No se cancela la
  suscripción del navegador ni se toca el permiso** (eso lo hace sólo el
  interruptor de Ajustes, `unsubscribeFromPush`, que sigue yendo por
  `DELETE /push/subscribe` con la sesión).
- **"Ver como" de admin:** mientras se impersona no se registra ni se da de
  baja nada. El dispositivo es de la admin: no tiene que recibir los avisos
  de la persona que está viendo ni perder los suyos. "Cerrar sesión"
  impersonando sólo vuelve a la cuenta admin. Tampoco se puede cambiar a
  mano: el interruptor de Ajustes (`components/PushToggle.tsx`) queda
  deshabilitado con una línea que lo explica, y el pedido de activar las
  notificaciones (`requestOptIn`, `lib/push-prompt-context.tsx`) no se
  muestra ni se da por mostrado. En los dos casos el token es el de la
  persona vista: prenderlas dejaba el dispositivo de la admin a su nombre, y
  apagarlas le cancelaba a la admin las suyas.
- **Verificación en dos pasos de la admin (ADR-0023):** el registro y la
  baja son pedidos que la app hace por su cuenta, sin que una pantalla los
  pida. `POST /push/subscribe` responde el 403 del candado como cualquier
  otro endpoint; la baja ya no lleva sesión (`POST /push/release` es
  pública), así que el candado no la alcanza. Los dos van por
  `backgroundApi` (`lib/api.ts`), que le devuelve el error a quien llamó
  pero no avisa al manejador del candado: el registro no lleva al alta ni
  cierra una sesión vieja antes de que una pantalla pida algo, y la baja
  (que contesta con la sesión ya cerrada) no devuelve al alta, o al login, a
  quien acaba de salir. Con el alta pendiente (`twoFactorSetupPending`) el
  registro ni se manda. El dispositivo queda registrado cuando la sesión
  verificada se abre (`adoptSession` o `completeTwoFactor`: token nuevo, el
  efecto corre solo). La sesión de antes de activar la verificación, que el
  candado cierra cuando una pantalla pide algo (`two_factor_required`),
  también da de baja el dispositivo.
- **Acceso invitado:** la sesión de invitado registra el dispositivo como
  cualquier otra. Las cuentas invitadas son una por rol y las comparten
  todos los que entran con el PIN, así que quien explora como invitada en un
  navegador que ya tenía el permiso concedido recibe los avisos que generan
  otras personas en esa cuenta, y los sigue recibiendo si cierra la pestaña
  sin "Cerrar sesión". Es lo que dice la regla (la cuenta invitada es la que
  tiene la sesión abierta) y es lo esperado: no registrarlo dejaría el
  dispositivo a nombre de la cuenta real anterior cuando su baja no llegó,
  que es peor. El frontend, además, no distingue una sesión de invitado de
  otra.

### Activar desde Ajustes: orden de los pasos (2026-11-21)

Contexto: la dueña no podía activar en Android/Chrome; la causa **no está confirmada** (no se reprodujo en un Android real; los logs mostraban `GET /push/public-key` 200 y ningún `POST /push/subscribe`). Estos pasos corrigen la hipótesis más probable.

`subscribeToPush` (`frontend/lib/push.ts`) pide el permiso **primero**, dentro
del toque (`Notification.requestPermission()` cuando está en `default`): el
aviso del navegador necesita la activación del toque, que dura pocos segundos,
y la clave VAPID (backend que puede arrancar en frío) tarda más. La clave y el
registro del service worker salen en paralelo; antes de `pushManager.subscribe`
se espera al worker **activo** (`navigator.serviceWorker.ready`; un solo tope,
`WORKER_READY_TIMEOUT_MS`, cubre bajar `/sw.js`, registrar y activar), porque `register` resuelve mientras se instala y
Chrome rechaza `subscribe` sin worker activo. La persona ve siempre el mismo
aviso; la causa queda en Sentry (`push-activar: <motivo>`, etiqueta
`push_activar`): `sin-clave`, `sin-worker`, `suscripcion`,
`servidor-<status>` o `servidor-red`, con el nombre del error entre paréntesis cuando hay (`sin-worker (registro-SecurityError)`, `sin-worker (tiempo)`, `suscripcion (NotAllowedError)`). Que la persona rechace o cierre el diálogo de permiso no se registra (es su decisión). Nunca el mensaje ni el endpoint.

### Baja del dispositivo (2026-11-18)

`/privacidad` dice que el identificador del dispositivo «se borra al
desactivarlas y al cerrar sesión en ese dispositivo». Hasta acá la baja era
un solo intento con el token de la sesión: sin red, o con el token ya
vencido, la fila quedaba en `push_subscriptions` y el dispositivo seguía
recibiendo los avisos de esa cuenta. Tampoco había baja cuando la sesión
terminaba sola. Ahora hay una baja que no depende del token, con reintento,
y dos borrados de servidor; el interruptor de Ajustes no cambió.

Lo que se borra es lo que el texto promete: al desactivar y al cerrar
sesión (o cuando el servidor cierra las sesiones). **No se borra por
inactividad**: ver el primer límite, más abajo.

- **Baja sin sesión, con prueba del dispositivo.** `POST /push/release`, sin
  autenticar, cuerpo `{endpoint, auth, user_id}`. Borra la fila sólo si
  coinciden las tres cosas (`PushService.release`,
  `PushSubscription.is_released_by`): el `endpoint`, la clave `auth` de esa
  suscripción (comparada en tiempo constante) y que la fila siga siendo de
  `user_id`. La prueba es `auth`, el secreto que sólo conocen ese navegador
  y el servidor; `user_id` no prueba nada: está para que una baja vieja no
  borre el registro de otra cuenta que ya entró en ese dispositivo, así que
  el orden en que llegan una baja y un registro de cuentas distintas no
  importa. Responde 204 siempre, coincida o no. Valida el `endpoint` igual
  que el alta (servicio push conocido) y tiene límite por IP (30 por
  minuto).
- **El navegador la deja pendiente y la reintenta.**
  `releasePushFromAccount(accountId)` (`lib/push.ts`) lee el `endpoint` y
  `keys.auth` de la suscripción del navegador y manda la baja por
  `backgroundApi` sin token. Antes de mandarla anota el id de la cuenta en
  `localStorage` (`staffya_push_release_pending`: una lista corta de ids,
  nunca el endpoint ni la clave) y lo borra cuando el servidor contesta 204.
  Se anota antes, y no recién al fallar, para cubrir a quien cierra sesión y
  cierra la app con el pedido en camino. Si falla por red, no contesta en 20
  segundos, 429 o 5xx, queda anotada; un rechazo definitivo (4xx) o un
  navegador que ya no tiene suscripción la descartan.
  `retryPendingPushReleases` la vuelve a mandar al montar `AuthProvider`, en
  el evento `online` y al volver la pestaña al frente. No manda la de la
  cuenta que tiene la sesión abierta en ese navegador ni repite la que esa
  pestaña ya tiene en camino. Cada intento queda como `lastRelease`: el
  registro sigue saliendo después de la baja en camino.
- **Al abrir sesión** `claimPushForAccount(token, accountId)` descarta la
  pendiente de esa misma cuenta antes de registrar (volvió a entrar: el
  registro la deja bien) y reintenta las de otras.
- **La sesión que termina sola.** La pestaña que detecta el fin
  (`endSession`: renovación rechazada por vencida, revocada o suspendida, al
  abrir la app o con la sesión en curso; y el cierre que fuerza el candado
  de dos pasos) da de baja el dispositivo para la cuenta que tenía la
  sesión, por el mismo camino. La pestaña que sólo refleja un cierre hecho
  en otra **no** manda nada: la otra ya lo hizo, la pendiente es de todas
  (`localStorage`), y una segunda baja en vuelo podría llegar después de un
  reingreso y borrar el registro nuevo.
- **Suspensión (ADR-0024).** `AdminService.suspend_user` borra todos los
  dispositivos de la cuenta por el puerto `AccountDeviceRemover`
  (`admin/application/ports.py`, adaptador en `admin/api/dependencies.py`),
  después de marcarla suspendida. Si el borrado falla se registra y la
  suspensión queda hecha. Reactivar no restaura nada: el dispositivo se
  registra solo en el próximo ingreso.
- **Barrido de las cuentas con las sesiones revocadas.** La pasada de
  retención del scheduler (una vez por día) corre un paso que entra desde
  `app/main.py` (`retention_steps`):
  `notification/infrastructure/device_sweep_job.py` borra los dispositivos
  de las cuentas que se quedaron sin sesión **por una revocación**.
  notification se lo pregunta a identity por el puerto `SessionRevocations`
  (`notification/application/ports.py`; el adaptador usa
  `RefreshSessionRepository.user_ids_ended_by_revocation`). Una cuenta entra
  si y sólo si se dan las tres cosas:
  1. no tiene ninguna sesión viva (una fila de `refresh_sessions` sin vencer
     y sin revocar);
  2. tiene al menos una fila;
  3. su fila más reciente (`created_at`) está revocada.

  Entran: quien cerró sesión en todos lados, la contraseña restablecida, el
  refresh reutilizado fuera de la ventana de gracia (ADR-0002, actualización
  2026-11-19: dentro de los 30 s, y una sola vez, se revoca sólo la sucesora
  que no llegó, así que tampoco quedan sesiones huérfanas que le escondan la
  cuenta al barrido) y la suspendida (todas revocan), **mientras la cuenta
  no vuelva a entrar en ningún lado**. No entran: la rotación normal (la anterior revocada, la nueva
  viva), la cuenta inactiva (la última fila venció sin revocar, aunque haya
  revocadas más viejas de las renovaciones) y la que ya no tiene filas.
  Todos los ingresos crean su fila (contraseña, Google, invitado y código de
  dos pasos pasan por `IdentityService._issue_tokens`; cada renovación la
  guarda en la misma transacción que rota la anterior, desde el 2026-11-19).
  Una revocada hace menos de lo que dura un access token (15 minutos)
  todavía cuenta como viva: el alta de dos pasos y reclamar una cuenta con
  Google revocan y recién después guardan la sesión nueva, y sin ese margen
  un barrido que cayera justo ahí le borraría el dispositivo a alguien con
  la sesión abierta. "Ver como" de la
  admin da un access token sin sesión de refresh, pero el frontend no
  registra nada mientras se impersona, así que no hay dispositivo en juego.
  El barrido corre **antes** de que la misma pasada borre las sesiones
  vencidas hace más de 7 días (`delete_expired_before` las borra revocadas o
  no): una revocada que ya cumplió el plazo alcanza a verse.

Con esto quedan cubiertos los casos que antes estaban abiertos: contraseña
restablecida y refresh token reutilizado (barrido, si la cuenta no volvió a
entrar antes; si volvió, ver el límite 2); suspensión (borrado directo); cierre de sesión sin red o con el
token vencido (pendiente y reintento, y el barrido si el navegador nunca
vuelve); sesión que vence o se revoca y la app se abre ahí (la baja del
navegador). Los dispositivos donde alguien cerró sesión antes de estos
cambios se limpian con el primer barrido, si lo último que hizo la cuenta
fue cerrar sesión y no volvió a entrar en ningún lado.

Lo que queda abierto:

1. **Sesión vencida por inactividad con la app cerrada: el dispositivo
   sigue registrado hasta que se abre la app ahí** (límite conocido y a
   propósito, decisión del 2026-11-18). El barrido no borra los dispositivos
   de una cuenta cuya sesión sólo venció por no abrir la app en 30 días.
   Tres motivos: `/privacidad` promete el borrado al desactivar y al cerrar
   sesión, no por inactividad; a quien no entra hace un mes, el aviso de un
   turno urgente cerca es justo lo que lo trae de vuelta; y borrar en masa
   en el primer barrido después del deploy era tocar datos de producción más
   allá de lo prometido. Cuando la persona abre la app, la pestaña detecta
   la sesión vencida y da de baja el dispositivo (la baja del navegador).
2. **El barrido es por cuenta, no por dispositivo** (límite aceptado). Si la
   cuenta sigue con una sesión viva en otro dispositivo, el dispositivo
   donde cerró sesión y la baja nunca llegó se da de baja recién cuando se
   abre la app ahí. Y al revés: si lo último que hizo la cuenta fue cerrar
   sesión, se borran todos sus dispositivos, también uno donde otra sesión
   más vieja había vencido sola. Lo mismo para las cuentas invitadas, que
   comparten todos los que entran con el PIN.

   El caso que más importa de este límite: **quien restablece la contraseña
   y vuelve a entrar enseguida** (lo normal), y el alta de dos pasos o la
   cuenta reclamada con Google, que revocan todo y abren una sesión nueva en
   el mismo pedido. La cuenta queda con una sesión viva, así que el barrido
   no borra nada, y el dispositivo donde estaba la sesión vieja (quizás el
   que motivó el cambio de contraseña) sigue registrado hasta que alguien
   abre la app ahí. Cerrarlo del todo es borrar los dispositivos de la
   cuenta en el momento de `revoke_all_for_user` (puerto identity →
   notification); el dispositivo legítimo se vuelve a registrar solo en su
   próximo ingreso. No se hizo acá: es una regla nueva.
3. **Entre la revocación y el barrido** puede pasar hasta un día (más si el
   servidor no tuvo ninguna pasada). En ese rato el dispositivo sigue
   recibiendo avisos si nadie abre la app ahí.
4. **Una revocación que el barrido no llega a ver.** La retención borra cada
   sesión 7 días después de vencer, revocada o no. Una sesión revocada
   mientras estaba viva dura entre 7 y 37 días más: sobran pasadas. Los dos
   bordes: una fila ya vencida que se revoca en los 15 minutos anteriores a
   la pasada que la borra (el margen la da por viva y después ya no está), y
   la cuenta inactiva hace más de 37 días que restablece la contraseña (no
   le queda ninguna fila que revocar, así que el barrido no tiene con qué
   decidir). En los dos el dispositivo queda como el de una cuenta inactiva
   (límite 1).
5. **Carreras que quedan sin ordenar, poco probables.** Una baja que tarda
   más de 10 segundos y llega después del registro de la **misma** cuenta
   (Ajustes dice "Activadas" y no llega nada hasta volver a cargar la app).
   Dos pestañas: la que reintenta una pendiente mientras en otra vuelve a
   entrar la misma cuenta (la pestaña que no ingresó se recarga con la
   sesión nueva y vuelve a registrar). Un cierre de sesión con el registro
   de esa misma sesión todavía en camino. Y el barrido que lee «revocada»
   un instante antes de un ingreso: borra la fila y el dispositivo se vuelve
   a registrar la próxima vez que la app se carga.
6. **El registro que no llega** por un corte justo al abrir la sesión no se
   reintenta en esa sesión; se repite al volver a cargar la app.
7. **El texto de `/privacidad`.** Hoy dice: "Notificaciones: si las activás,
   guardamos el identificador que tu navegador nos da para mandarte avisos.
   Se borra al desactivarlas y al cerrar sesión en ese dispositivo." La
   segunda oración es cierta (y ahora se borra en más casos de los que
   promete). Lo que sigue sin contar es la primera parte de la regla: a
   quien entra en un navegador donde otra persona ya las había activado (y a
   quien entra como invitada) se le guarda ese identificador sin que las
   haya activado ella. No se tocó: cambiar un texto legal es decisión de
   Julieta, y va con `LEGAL_TERMS_VERSION` (backend y `frontend/lib/legal.ts`)
   en el mismo PR.

Tests: `backend/tests/test_push.py` (el mismo `endpoint` suscripto por dos
cuentas desde el mismo navegador queda en una fila a nombre de la última y
un aviso para la primera ya no sale a ese dispositivo; conocer un `endpoint`
ajeno sin sus claves no alcanza para quedárselo; la misma cuenta dos veces
sigue siendo una fila), `backend/tests/test_baja_del_dispositivo.py` (la
baja sin sesión: qué borra, qué no y que responde igual, el orden contra el
registro de otra cuenta, el límite por IP; la suspensión; el barrido: a qué
cuentas les borra y a cuáles no, caso por caso, con los recorridos reales de
cerrar sesión, restablecer la contraseña y reutilizar un refresh, y que
ningún ingreso deja una sesión sin fila),
`frontend/lib/push.test.ts` (qué manda cada helper, la pendiente y sus
reintentos, que no avisan al candado, que la baja cierra los avisos a la
vista y que el registro sale después de la baja que sigue en camino, con
tope), `frontend/lib/auth-context.test.tsx` (cuándo se llaman: ingreso,
sesión recuperada, cierre aunque la baja falle, sesión que termina sola en
esta pestaña y la que sólo se refleja, reintentos al abrir, con conexión y
al volver la pestaña, impersonación, alta y código de dos pasos
pendientes), `frontend/lib/auth-context.two-factor-gate.test.tsx` (con
`lib/push` real: ni el registro ni la baja disparan el candado, y la sesión
que el candado cierra da de baja el dispositivo),
`frontend/components/PushToggle.test.tsx`,
`frontend/lib/push-prompt-context.test.tsx` (los dos en "Ver como") y
`frontend/e2e/push-cuenta-actual.spec.ts` (los recorridos en el navegador:
dos cuentas, cerrar sesión sin conexión y volver a abrir, la misma cuenta
que vuelve con su baja pendiente, la sesión que vence sola, salir y volver a
entrar con la baja en camino, "Ver como" y admin con el alta pendiente).

### Derivación de las decisiones

**Hook en el repositorio, no un `PushService` que cada módulo tenga que
llamar.** La alternativa — agregar `await push_service.notify(...)` en cada
uno de los ~10 call-sites de `notifications.add(Notification(...))`
distribuidos en `shift`, `chat`, `review`, `application` — significaba tocar
4 módulos y arriesgarse a que alguien agregue un caso nuevo sin acordarse del
push. El repositorio ya hace un side-effect equivalente ahí mismo
(`ws_manager.broadcast_notification`, notificación en vivo por WebSocket):
agregar el push al lado es **el mismo patrón que el código ya elegía**, no
uno nuevo, y garantiza que cualquier notificación in-app futura — sin tocar
nada — también intente push.

**El repositorio de infraestructura arma su propio sender (no inyectado por
constructor).** Cambiar la firma de `SqlAlchemyNotificationRepository(session)`
a `(session, push_sender)` rompía los 5 call-sites que la construyen
directamente (`shift`, `chat`, `review`, `application`,
`notification/api/dependencies.py`). En cambio, `_get_push_sender()` es una
función privada del módulo que lee `settings` (mismo criterio que
`get_email_sender`). Para tests, se pisa con
`monkeypatch.setattr("...repositories._get_push_sender", lambda: fake)` —
patrón explícito de pytest, sin ensuciar el código de producción con un seam
de test.

**`WebPushSender` envuelve `pywebpush` (síncrona) con `asyncio.to_thread`.**
`pywebpush.webpush()` usa `requests` por debajo — bloquear el loop async del
proceso en cada push sería peor que el envío en sí. Mismo criterio que
cualquier librería síncrona en un proyecto async.

**Actualización 2026-12-20:** `public/sw.js` ahora tiene un handler `fetch`, pero
sólo para las navegaciones que fallan por red (responde `/offline.html`, la única
entrada de la caché `oido-offline-v3`) y se registra siempre
(`components/RegistroServiceWorker.tsx`). Sigue sin cachear código ni páginas.

**Sin caching en el service worker.** El repo no tenía service worker.
Agregar uno con estrategia de cache (aunque fuera "sólo para que la PWA
instale") es una superficie nueva de bugs post-deploy (assets viejos
atrapados en cache — es explícitamente el problema que el comentario de
`conciliacion-bancaria/frontend/public/sw.js` describe y por el que Cuadra
tiene un CACHE_NAME versionado + purga de caches viejos en `activate`). Acá
se evitó el problema entero: `public/sw.js` sólo escucha `push` y
`notificationclick`, no intercepta `fetch`, no cachea nada. Si más adelante
se quiere PWA instalable con offline real, es un cambio aparte y explícito.
(Desde el 2026-12-26, al tocar un aviso con la app abierta el service worker
no recarga la página: le pide que vaya sola, ver `components/AvisoDelTelefono.tsx`.)

**Prompt de opt-in disparado por código de negocio, no por un timer o al
aterrizar.** `usePushPrompt().requestOptIn()` se llama explícitamente después
de: primera postulación exitosa del trabajador (`app/feed/page.tsx` y
`app/map/page.tsx`, los dos flujos de "postularme") y primer turno publicado
del comercio (`app/shifts/new/page.tsx`, al salir de la confirmación «Turno publicado»: Cerrar, Escape, Ver mi turno o Atrás). `alreadyDecided()` en
`push-prompt-context.tsx` evita mostrarlo de nuevo si ya se decidió a nivel
navegador (`Notification.permission !== "default"`) o si ya se mostró antes
en este dispositivo (`localStorage`).

### Tests

`backend/tests/test_push.py` (6 casos): clave pública sin VAPID configurado,
suscripción requiere auth, suscribir/desuscribir (con idempotencia), crear
una notificación dispara push a las suscripciones del usuario, crear una
notificación **sobrevive** si el envío de push explota (no propaga la
excepción), y crear una notificación sin ninguna suscripción no rompe nada.

### Migración

`backend/alembic/versions/0013_create_push_subscriptions_table.py` — probada
contra un Postgres real de este entorno (`upgrade head` → tabla con FK+índices
correctos → `downgrade -1` → tabla desaparece limpio → `upgrade head` de
nuevo, sin errores). No se pudo usar SQLite para esto (la migración usa
`postgresql.UUID` explícito, como todas las anteriores del proyecto) — se
necesita Postgres real, que este entorno sí tenía disponible
(`pg_ctlcluster 16 main start`, DB `staffya` preexistente).

### Variables de entorno nuevas

| Var | Dónde | Nota |
|---|---|---|
| `VAPID_PUBLIC_KEY` | Backend (Render) **y** Frontend (Vercel, vía `GET /push/public-key` — no hace falta duplicarla como env var de Vercel) | Par de claves VAPID, formato base64url sin padding. |
| `VAPID_PRIVATE_KEY` | Backend (Render) | **Nunca** en el frontend. |
| `VAPID_CONTACT_EMAIL` | Backend (Render), opcional | Default `soporte@staffya.com`. Contacto del claim `sub` de VAPID (lo puede pedir el proveedor push si una suscripción abusa del canal). |

**Cómo generar el par de claves** (una sola vez, no hay endpoint para esto a
propósito — a diferencia de Cuadra, que expone `POST /push/setup` para
generarlas desde el panel; acá se prefirió no dejar un endpoint que genere
secretos criptográficos en producción):
```bash
python3 -c "
from py_vapid import Vapid
import base64
v = Vapid(); v.generate_keys()
priv = v.private_key.private_numbers().private_value.to_bytes(32, 'big')
print('VAPID_PRIVATE_KEY=' + base64.urlsafe_b64encode(priv).rstrip(b'=').decode())
nums = v.public_key.public_numbers()
pub = b'\x04' + nums.x.to_bytes(32, 'big') + nums.y.to_bytes(32, 'big')
print('VAPID_PUBLIC_KEY=' + base64.urlsafe_b64encode(pub).rstrip(b'=').decode())
"
```
(Requiere `py-vapid`, que ya se instala como dependencia transitiva de
`pywebpush`.)

Sin ambas claves: `NullPushSender` — el toggle de `/profile` no aparece (
`GET /push/public-key` devuelve `null`), nada se rompe.

### Fricción de esta sesión (para quien retome)

`pywebpush` depende de `http-ece`, que sólo publica sdist en PyPI (sin
wheel). El entorno de desarrollo de esta sesión no pudo construirlo — un bug
de `distutils`/Debian del sandbox (`AttributeError: install_layout`,
reproducible con cualquier paquete legacy basado en `setup.py`, no específico
de `http-ece`), ajeno al código de este PR. `WebPushSender` importa
`pywebpush` de forma perezosa (recién dentro de `_send_sync`, no a nivel de
módulo), así que esto **no bloqueó** collection de tests ni el arranque de la
app — pero **Render debería verificar que el build instala `pywebpush`
correctamente** en el primer deploy de esta feature (ambiente limpio con
imagen oficial de Python, sin el parche de Debian — debería instalar sin
problema, pero no se pudo confirmar end-to-end en esta sesión).

## Feature 3 — Reingreso con huella/PIN (passkeys WebAuthn)

**No implementado.** Diseño para la próxima sesión que lo retome.

### Alcance

- **Registro de passkey** desde `/profile` (usuario ya logueado): botón
  "Activá el ingreso con huella" → `navigator.credentials.create()` con las
  `options` que da el backend → el backend verifica la attestation y guarda
  el credential.
- **Login con passkey** desde `/login`: botón "Entrar con huella" →
  `navigator.credentials.get()` → el backend verifica la assertion y emite
  los mismos tokens JWT que `/auth/login`.
- Discoverable credentials (resident keys) para no pedir email antes de
  tocar el sensor — UX equivalente a "Entrar con Google": un botón, sin
  formulario previo.

### Backend — diseño de módulo (`identity`, mismo módulo que Google)

Librería: `py_webauthn` (`webauthn` en PyPI) — implementa las ceremonias
WebAuthn/FIDO2 server-side (generación de `options`, verificación de
attestation/assertion) sin reinventar la criptografía.

**Entidad nueva** `WebAuthnCredential` (`domain/entities.py`):
```python
@dataclass
class WebAuthnCredential:
    user_id: UUID
    credential_id: bytes      # id opaco del authenticator, base64url en la wire
    public_key: bytes         # clave pública COSE, para verificar el próximo login
    sign_count: int           # contador anti-clonado (debe crecer en cada uso)
    transports: list[str]     # ["internal"], ["usb","nfc"], etc. (hint de UI)
    id: UUID
    created_at: datetime | None
    last_used_at: datetime | None
```

**Challenge efímero**, NO una tabla — usar el mismo mecanismo que ya existe
para el rate limiting (`core/rate_limit.py`, en memoria) o, si hace falta
sobrevivir un restart del proceso, una tabla `webauthn_challenges` (id,
challenge, user_id nullable, expires_at ~5 min, ver patrón de
`password_reset_tokens` para el TTL). Empezar en memoria; sólo migrar a tabla
si en producción con múltiples workers el challenge de un worker no lo ve
otro (Render hoy corre 1 worker — ver comentario de `rate_limit.py`, mismo
trade-off aceptado ahí).

**Endpoints** (`api/routes.py`, mismo router `/auth`):
| Método | Ruta | Requiere sesión | Qué hace |
|---|---|---|---|
| POST | `/webauthn/register/options` | Sí | Genera las `PublicKeyCredentialCreationOptions` (challenge + info del usuario) |
| POST | `/webauthn/register/verify` | Sí | Verifica la attestation, guarda el `WebAuthnCredential` |
| POST | `/webauthn/login/options` | No | Genera `PublicKeyCredentialRequestOptions` (discoverable, sin `allowCredentials` fijo) |
| POST | `/webauthn/login/verify` | No | Verifica la assertion, busca el credential por `credential_id`, valida `sign_count`, emite tokens JWT (mismo `_issue_tokens` que Google/password) |

**Migración**: tabla `webauthn_credentials` (número siguiente tras esta
entrega, verificar el real corriendo `ls backend/alembic/versions` al
retomar — quedó en `0013` con esta entrega).

**Config nueva**: `webauthn_rp_id` (Relying Party ID = dominio, ej.
`staffya.com.ar` en prod / `localhost` en dev — **debe coincidir con el
dominio real**, WebAuthn lo exige) y `webauthn_rp_name` ("Staffya").

### Frontend — diseño

- `lib/webauthn.ts`: wrappers de `navigator.credentials.create/get` +
  conversión base64url ↔ `ArrayBuffer` de los campos binarios (`challenge`,
  `credential_id`, etc. — la Credential Management API trabaja en binario, la
  wire HTTP en base64url; hay que convertir en ambas direcciones, con
  cuidado de no reusar ciegamente `urlBase64ToUint8Array` de `lib/push.ts`
  sin revisar el padding de cada caso).
- Botón "Activá el ingreso con huella" en `/profile` (junto a `PushToggle`,
  mismo patrón de sección).
- Botón "Entrar con huella" en `/login`, junto al de Google — mostrar sólo si
  `window.PublicKeyCredential` existe (feature-detect, mismo criterio que
  `isPushSupported()`).

### Tests — cómo verificarlo sin un dedo real

Playwright soporta **Virtual Authenticators** vía CDP
(`page.context().newCDPSession()` + `WebAuthn.enable` +
`WebAuthn.addVirtualAuthenticator`) — permite simular un sensor de huella
real en Chromium sin hardware, para e2e de registro + login. Para tests de
backend (pytest), `py_webauthn` trae utilidades para generar
attestation/assertion sintéticas en sus propios tests — revisar
`tests/` del paquete como referencia antes de escribir los propios.

### Por qué se dejó afuera de esta entrega

Tiempo: ya se habían completado e integrado Google (feature de mayor
prioridad explícita) y push (con hook cruzando 5 módulos + migración
verificada) con la profundidad de testing que un cambio de superficie de auth
requiere. WebAuthn agrega una tercera ceremonia criptográfica completa
(challenge/attestation/assertion) que, apurada, es exactamente el tipo de
feature donde un bug no se nota en review pero sí en producción (alguien
queda sin poder loguearse, o peor). Se prefirió dejarla bien diseñada en vez
de a medias.
