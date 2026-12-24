# ADR-0040 — El alta abre la sesión y los hashes de contraseña tienen tope

**Estado:** aceptado (Abril, 2026-12-16) · **Fecha:** 2026-12-16 ·
**Complementa** [ADR-0035](./ADR-0035-sesion-en-cookies.md) (la sesión en
cookies), [ADR-0002](./ADR-0002-sesiones-revocables.md) (sesiones revocables)
y [ADR-0030](./ADR-0030-cupo-gratis-y-topes-de-gasto.md) (cupo gratis). No
cambia el costo de bcrypt (12) ni el modelo de datos: no hay migración.

## Contexto

- Calcular el hash de una contraseña (bcrypt, costo 12) es, por lejos, el
  trabajo más caro en CPU que hace el servidor, y la instancia es chica
  (una fracción de núcleo).
- Un alta por mail pasaba la contraseña **dos veces** por bcrypt: una en
  `POST /auth/register` y otra en el `POST /auth/login` que la app hacía
  enseguida para abrir la sesión.
- El hash se calculaba con la conexión de la base ya tomada por el pedido, y
  no había límite de cuántos hashes corrían a la vez. Con muchas altas
  juntas, el servidor no degradaba: dejaba de contestar también a quienes ya
  estaban adentro.
- Las cuentas que no entran con contraseña (Google, invitada) igual pagaban
  un hash, el de una contraseña al azar que nadie conoce.
- Dos altas simultáneas con el mismo email terminaban en un error interno en
  vez del «ya existe» de siempre.
- `/health` no toca la base (a propósito, para no despertar a Neon en cada
  chequeo de Render), así que nada decía si la base contestaba.

La línea de base y la medición posterior se hicieron en laboratorio (misma
máquina, mismo límite de CPU, mismos scripts); los números están en la
[bitácora](../historial/2026-12-16-capacidad-del-alta.md). **Son de
laboratorio: no certifican capacidad de producción.**

## Decisión

### 1. El alta abre la sesión

`POST /auth/register` deja las mismas dos cookies que `POST /auth/login`
(misma función, `session_cookies.py`) y contesta el mismo cuerpo
(`SessionResponse`, con el usuario adentro), con 201. La app ya no llama al
ingreso después del alta: **un hash por alta en vez de dos**.

- No cambia nada de lo que el alta exige: términos, fecha de nacimiento,
  origen, Turnstile, límite por IP, mail de verificación, respuesta del email
  repetido.
- El alta pública nunca crea una cuenta admin (lo impide el esquema de la API
  y, además, una guarda en el servicio), así que la sesión que abre no tiene
  segundo paso que saltear.
- **Compatibilidad.** El servidor nuevo atiende a la app anterior (alta y
  enseguida ingreso: las dos llamadas siguen funcionando). La app nueva
  tolera un servidor anterior: si la respuesta del alta no trae el usuario,
  hace el ingreso como antes. Ese respaldo se puede quitar cuando no queden
  pestañas con la versión vieja.
- **El ingreso cierra la sesión que reemplaza.** Si el navegador que
  ingresa traía una sesión de la misma cuenta, el ingreso la revoca
  (`IdentityService.close_replaced_session`): su cookie se pisa con la
  nueva y ya no la puede usar nadie. Una cookie de otra cuenta, vencida o
  ilegible se deja como está.

### 2. Ningún hash corre con una conexión de la base tomada

Cada turno de hash cierra la transacción de lectura del pedido antes de
calcular (`core/database.py::release_connection`, enganchado en
`GatedPasswordHasher(before_hash=…)`). Si quedaran cambios sin confirmar,
falla en vez de confirmarlos a ciegas. El mail de verificación ya salía
después de confirmar la cuenta, sin conexión tomada: no cambia.

### 3. Tope de hashes a la vez (`core/password_gate.py`)

- **Admisión antes de tocar la base.** Hay una cantidad fija de lugares
  (los que calculan más los que esperan). Quien no entra recibe la respuesta
  en el acto, sin haber hecho ninguna consulta.
- **Y antes del límite de intentos y de Turnstile.** El alta y el ingreso
  miran primero si hay lugar (`HashGate.ensure_room`, sin ocuparlo): un
  rechazo por falta de lugar no le cuenta a la persona un intento del
  límite por IP ni le gasta la comprobación anti-robots. El límite por IP
  no cambia para los pedidos que entran.
- **Cola acotada en cantidad y en tiempo.** Los admitidos esperan su turno
  de CPU como mucho unos segundos. **Los ingresos pasan primero, pero no
  más de dos seguidos** mientras espere otro pedido; dentro de cada grupo
  vale el orden de llegada.
- **Hilos propios.** bcrypt no usa los hilos compartidos de asyncio (los del
  envío de push).
- **El lugar se devuelve cuando termina el hilo, no cuando termina el
  pedido.** Si el navegador corta, bcrypt sigue calculando y la CPU sigue
  ocupada; devolver el lugar antes dejaría entrar más cálculos que los
  configurados.
- **Reserva sólo para el ingreso.** El alta, la contraseña nueva y lo
  interno comparten los lugares no reservados; los reservados son de quien
  ingresa con su contraseña. A su vez **el ingreso deja siempre un lugar
  libre para el resto**: con una reserva de al menos 1, ninguno de los dos
  grupos puede dejar al otro en cero. Con `PASSWORD_HASH_LOGIN_RESERVE=0`
  el ingreso no tiene lugar asegurado: es lo que esa configuración pide, y
  no es un valor recomendado.
- **Un aviso en el registro cada 10 s como mucho**, y no una línea por
  pedido rechazado: el primero de una tanda en el acto y los que siguen,
  contados, al cerrar la ventana.
- **Qué pasa por el tope:** el alta por mail, el ingreso (también su hash de
  relleno, el que evita distinguir un email que existe de uno que no) y la
  contraseña nueva (`reset_password`). Los hashes sueltos
  (`hash_password_async`, que usa el panel de admin) pasan por el mismo tope.
- **El excedente recibe 503**, con `Retry-After: 5` y
  `{"detail": {"code": "server_busy", "message": "Está entrando mucha gente.
  Probá de nuevo en unos segundos."}}`. Es 503 y no 429 porque no es culpa de
  la persona. La app muestra ese texto, deja el botón deshabilitado los
  segundos que dice `Retry-After` y **no reintenta sola**.

Valores por variable de entorno (los valores por defecto son para medio
núcleo):

| Variable | Render Starter (0,5 CPU) | Render Free (0,15 CPU) |
|---|---|---|
| `PASSWORD_HASH_CONCURRENCY` | 1 | 1 |
| `PASSWORD_HASH_QUEUE` | 7 | 2 |
| `PASSWORD_HASH_MAX_WAIT_SECONDS` | 6 | 6 |
| `PASSWORD_HASH_LOGIN_RESERVE` | 2 | 1 |
| `PASSWORD_HASH_RETRY_AFTER_SECONDS` | 5 | 5 |

Son valores iniciales de configuración, elegidos para que quien entra espere
menos que la paciencia de la app (12 s). No son capacidad certificada.

### 4. Las cuentas sin contraseña llevan una marca, no un hash

Las cuentas creadas con Google, la invitada y la reclamada guardan la
constante `NO_PASSWORD_HASH` (`identity/domain/value_objects.py`) en
`hashed_password`. Reemplaza lo decidido en `ACCESO_MODERNO.md` (un hash de
bcrypt de un secreto al azar).

- La marca **nunca se le pasa a bcrypt**. Ingresar con contraseña a una
  cuenta marcada hace el mismo trabajo que con un email inexistente (el hash
  de relleno, por el mismo tope) y se rechaza igual.
- «Olvidé mi contraseña» la reemplaza por un hash de bcrypt de verdad.
- Las cuentas de Google anteriores conservan el hash que tenían: no se
  migran.

### 5. El reclamo de una cuenta y la contraseña nueva, todo o nada

`UserRepository.change_credentials` confirma en **una** transacción:

- **Reclamo** (entra con Google la dueña de un email que otro registró sin
  confirmar): contraseña → marca, cuenta verificada y **todas** las sesiones
  revocadas. Siempre reemplaza la contraseña anterior. El cierre de los
  WebSocket y el mail de aviso van después de confirmar.
- **Contraseña nueva:** se lee y valida el token, se suelta la conexión, se
  calcula el hash y recién entonces, juntos: el token se gasta con un
  `UPDATE … WHERE used_at IS NULL` que exige exactamente una fila, se guarda
  la contraseña y se revocan las sesiones. Si algo falla, no cambia nada y
  el token sigue sirviendo.

### 6. Dos altas a la vez con el mismo email

El repositorio traduce la violación del índice único del email a
`EmailAlreadyExistsError`: una entra y la otra recibe el 409 de siempre.
Cualquier otra violación de integridad no se traduce.

### 7. `/health/db`

Ruta aparte: `SELECT 1` con tiempo máximo (`HEALTH_DB_TIMEOUT_SECONDS`, 5 s
por defecto), 200 o 503, sin detalles. El resultado se reusa 30 s, porque la
ruta es pública. `/health` no cambia y **sigue siendo el chequeo de Render**.
Cada consulta despierta a Neon: el monitor externo va **cada 30 minutos como
máximo** ([DEPLOY.md](../reference/DEPLOY.md)).

*Actualización 2026-12-23:* la misma ruta dice también si el reloj interno (el
scheduler) sigue dando señales, y contesta 503 si no. Va acá y no en `/health`
por la misma razón: la mira el monitor, no Render.

## Decisiones tomadas tras la revisión

El cambio pasó por una revisión adversaria (otro agente, sin ver las
conclusiones de quien lo escribió) y por la suite completa. Lo que salió de
ahí cambió cuatro cosas del diseño, y la segunda vuelta de la revisión, tres
más (las últimas filas). Las decidió quien coordinó la tanda, por pedido de
Abril (2026-12-16), que pidió dejar escrito el porqué.

| Qué se vio | Decisión | Por qué así | Qué mejora |
|---|---|---|---|
| El alta ahora abre una sesión; la app anterior hace alta e ingreso seguidos y dejaba una sesión viva que nadie podía usar ni cerrar | El ingreso revoca la sesión de la misma cuenta que traía el navegador | Es la única sesión que el ingreso vuelve inusable (le pisa la cookie). No toca otras sesiones ni otras cuentas, y no depende de que la app esté actualizada. Se descartó «no hacer nada»: una cuenta que cerraba sesión seguía figurando con sesión abierta | Cerrar sesión deja a la cuenta sin sesiones, como antes del cambio; el barrido que borra los dispositivos de aviso de quien cerró sesión vuelve a funcionar en ese recorrido |
| Un rechazo por falta de lugar contaba como intento en el límite por IP y gastaba la comprobación de Turnstile | Mirar si hay lugar antes que esos dos controles | El 503 le pide a la persona que reintente; contarle esos reintentos la castigaba por obedecer. Se descartó descontar el intento después: tocaba el limitador, que tenía que quedar igual | Quien reintenta cada pocos segundos entra cuando hay lugar, en vez de recibir «demasiados intentos» o «no pudimos comprobar que no seas un robot». Los pedidos admitidos siguen con el mismo límite |
| La reserva la podía usar también la contraseña nueva, que no tiene límite por IP | La reserva es sólo del ingreso | La reserva existe para quien ya tiene cuenta y quiere entrar. Se descartó validar el enlace antes de pedir lugar: rompía «admisión antes de tocar la base» | Una tanda de pedidos de contraseña nueva ya no puede dejar sin lugar al ingreso |
| La reserva daba un lugar para esperar, no el turno: un ingreso esperaba detrás de la fila de altas y podía vencer | Los ingresos pasan primero en la cola de CPU | Con una sola CPU calculando, el orden de llegada hacía inútil la reserva cuando cada hash tarda del orden de un segundo. El costo es que, con muchos ingresos seguidos, un alta espera más y puede recibir el 503 | En una tanda de altas, quien ingresa espera un hash en vez de toda la fila |
| 2.ª vuelta: con la prioridad anterior, una seguidilla larga de ingresos no dejaba terminar ningún alta. El ingreso no pide cuenta: lo dispara cualquier email | La ventaja del ingreso tiene techo: deja un lugar para el resto y cede el turno después de dos seguidos | Se descartó volver al orden de llegada (devolvía el problema de la fila anterior) y sumar una variable de entorno más (dos constantes en el módulo alcanzan). El costo: el ingreso usa un lugar menos y, con otros esperando, puede esperar un hash más | En la misma seguidilla las altas siguen saliendo (una de cada tres como máximo) y el ingreso conserva la mayor parte |
| 2.ª vuelta: si fallaba el cierre de la sesión reemplazada, el ingreso entero fallaba con la contraseña correcta | El cierre es al mejor esfuerzo: si falla se registra y el ingreso sigue | Es una limpieza; la sesión nueva ya existe y la anterior vence sola, como antes de este cambio | Un corte de la base en ese instante no le cuesta el ingreso a la persona |
| 2.ª vuelta: con el tope lleno cada pedido rechazado escribía una línea en el registro | Un aviso cada 10 s con la cuenta de rechazos | El registro tiene que decir que hubo rechazos y cuántos, no crecer con cada pedido | El registro no se llena en una tanda |

**Lo que se vio y no se cambió:**

- El panel de admin, la primera vez que arma sus cuentas de prueba, calcula
  dos hashes con la conexión tomada (`hash_password_async` no conoce la
  sesión del pedido). Es de uso interno y ocasional; arreglarlo es tocar
  otro módulo. «Ningún hash con una conexión tomada» vale para el servicio
  de identidad que arma la API.
- `release_connection` avisa si hay objetos del ORM sin confirmar, pero no
  puede ver un `UPDATE` ya enviado. Se llama siempre antes de cualquier
  escritura; quedó escrito en su comentario.
- `/health/db` es pública: el reuso de 30 s limita cuántas consultas hace,
  no impide que alguien la pida seguido y mantenga despierta la base. Eso
  ya se podía con cualquier ruta pública que lea la base.
- Un 503 por espera vencida (entró, pero no le llegó el turno a tiempo) sí
  cuenta para el límite por IP: ese pedido ya había pasado los controles.
  Lo mismo los pedidos que llegan en el mismo instante y ven lugar los dos:
  mirar no reserva, y uno de ellos puede recibir el 503 con el intento ya
  contado. Se descartó reservar el lugar antes de los controles: dejaba
  ocupar lugares a pedidos que todavía no pasaron la comprobación
  anti-robots.
- Ceder el turno tiene un costo: un pedido ya admitido puede esperar más
  que la fila que tenía adelante, porque lo pasan pedidos del otro grupo
  que llegaron después. Con los valores de medio núcleo y las dos clases
  mezcladas, el último de siete ingresos espera nueve hashes en vez de
  seis. Mientras el hash tarde menos de unos 0,67 s esa espera entra en los
  6 s; por encima, ese pedido recibe el 503 con el intento ya contado. En
  el laboratorio el hash tardó cerca de medio segundo a medio núcleo;
  **cuánto tarda en Render no está medido**, y si resulta más lento hay que
  bajar `PASSWORD_HASH_QUEUE`.
- La contraseña nueva comparte los lugares del alta y su ruta no tiene
  límite por IP propio. Un enlace que no sirve sale del tope sin calcular
  nada (ocupa su lugar sólo lo que tarda una consulta). Sumar la ruta a la
  regla del borde está anotado en `PENDIENTE_OPERATIVO.md`.
- Si la respuesta de un ingreso se pierde en el camino, el navegador se
  queda con la cookie de la sesión que ese ingreso ya cerró; cuando la app
  renueva con ella, la renovación lo toma como una sesión reusada y cierra
  todas las de la cuenta (ADR-0002). Hace falta ingresar desde un navegador
  que ya tenía sesión de esa cuenta, que se pierda la respuesta y no
  reintentar. Queda dentro de la tarea de renovación de sesión (abajo).

## Pendiente de seguridad (cerrado el 2026-12-17 por el ADR-0041)

> **Cerrado** por el [ADR-0041](./ADR-0041-generacion-de-sesiones.md): la
> cuenta lleva una generación de sesiones que coordina ingreso, renovación y
> cierre en bloque, y el ingreso que reemplaza una sesión la cierra como una
> rotación. Lo de abajo queda como se escribió el 2026-12-16.

**Una autenticación o renovación iniciada antes del reclamo (o de la
contraseña nueva) puede crear una sesión después de la revocación.** La
atomicidad del punto 5 garantiza que no queden a la vez la contraseña
anterior y las sesiones anteriores; no impide que un pedido que ya había
pasado la verificación escriba su sesión un instante después. Es el mismo
límite que ya anotaba ADR-0002 para `revoke_all_for_user`.

Lo cierra la tarea P1 de renovación de sesión (candado por cuenta), que
**deberá cubrir ingreso, renovación y revocación coordinadamente. No alcanza
con bloquear únicamente el endpoint de renovación.** Está en
[`STATUS.md`](../STATUS.md). La misma tarea tiene que mirar el ingreso que
reemplaza una sesión y cuya respuesta no llega (ver «Lo que se vio y no se
cambió»).

## Consecuencias

- En una tanda de altas, quienes entran esperan poco y el resto recibe un
  aviso claro para reintentar; quienes ya están adentro siguen usando la app.
- El techo de altas por minuto lo sigue poniendo la CPU: el tope no agrega
  capacidad, ordena la que hay. Subirlo es subir de plan o tocar los valores
  de la tabla midiendo.
- El 503 no distingue cuentas: se decide antes de leer la base.
- El tope vive en la memoria de un proceso. Con más de un proceso o más de
  una instancia, cada uno tiene el suyo (hoy hay uno).
- El panel de admin que crea cuentas de prueba puede recibir el 503 en una
  tanda; se reintenta.

## Lo que queda afuera

- El costo de bcrypt (seguía en 12). **Actualización 2026-12-18:** pasó a 10,
  configurable con `BCRYPT_ROUNDS` (mínimo 10), en la tanda final de la
  revisión previa a la beta: con una sola CPU el hash es lo que limita las
  altas por hora, y 10 es el mínimo que se recomienda hoy. Los hashes de costo
  12 ya guardados siguen verificando. Las cifras de capacidad de este ADR se
  midieron con costo 12: con 10 cada hash tarda cerca de la cuarta parte, sin
  medición nueva.
- La renovación de sesión y el candado por cuenta (P1, arriba).
- El límite de 5 altas por minuto por IP: no cambia.
- Dos altas simultáneas **con Google** del mismo email, o la primera cuenta
  invitada pedida dos veces a la vez, siguen terminando en error interno
  para una de las dos (ya pasaba; la otra entra). Anotado en `STATUS.md`.
