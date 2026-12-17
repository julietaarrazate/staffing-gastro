# ADR-0041 — La generación de sesiones de una cuenta

**Estado:** aceptado (Abril, 2026-12-17) · **Fecha:** 2026-12-17 ·
**Complementa** [ADR-0002](./ADR-0002-sesiones-revocables.md) (sesiones
revocables; cambia su punto 5 y cierra su «límite conocido» del candado por
cuenta), [ADR-0035](./ADR-0035-sesion-en-cookies.md) (la sesión en cookies) y
[ADR-0040](./ADR-0040-alta-con-sesion-y-tope-de-hashes.md) (cierra su
«pendiente de seguridad»). Migración `0068`. No cambia el costo de bcrypt ni
el tope de hashes.

## Contexto

Cerrar todas las sesiones de una cuenta y abrir una sesión nueva eran dos
operaciones sin coordinar.

- **Cierran todo:** la contraseña nueva, el reclamo de una cuenta sin
  confirmar al entrar con Google, la suspensión, el reuso de un token de
  renovación, el alta de los dos pasos y el script de plan B.
- **Abren una sesión:** el ingreso con contraseña, el alta, Google, la cuenta
  invitada, el paso del código de dos pasos y cada renovación.

Quien abre valida su credencial contra lo que leyó de la base y guarda la
sesión después. En el ingreso con contraseña, entre una cosa y la otra corre
bcrypt, sin conexión tomada (ADR-0040): segundos. Un cierre que cayera en ese
hueco revocaba las sesiones que existían y no la que estaba por guardarse. En
la renovación el hueco es de milisegundos y sólo existe con dos transacciones
solapadas, pero es el mismo (lo anotaba el ADR-0002).

Dos cosas más salieron al mirarlo:

- Un token de renovación revocado por un cierre en bloque, al volver, se
  trataba como reuso y **cerraba todo otra vez**, también las sesiones
  abiertas después del cierre. Quien cambiaba la contraseña desde el celular
  quedaba afuera en cuanto la compu, con su sesión anterior, despertaba.
- El token de acceso seguía sirviendo hasta 15 minutos después del cierre
  (ADR-0002, punto 5).

Y el ADR-0040 dejó anotado un caso para esta tarea: el ingreso que reemplaza
una sesión del mismo navegador y cuya respuesta no llega.

## Decisión

### 1. Un número por cuenta

`users.session_generation` (entero, empieza en 0). **Todo cierre en bloque lo
sube, en la misma transacción en la que revoca las filas** de
`refresh_sessions`, y antes que ellas (`_close_all_sessions` en
`identity/infrastructure/repositories.py`; lo usan `revoke_all_for_user` y
`change_credentials`). No hay otra forma de cerrar todo.

### 2. Una sesión se guarda sólo en la generación en la que se validó su credencial

`RefreshSessionRepository.add`, `rotate` y `use_rotation_grace` reciben la
generación que vio quien validó la credencial, y guardan sólo si la cuenta
sigue en ella. Lo comprueban tomando la fila de la cuenta (`SELECT … FOR
SHARE`) en la misma transacción que el guardado:

- si el cierre ya subió la generación, la sesión no se guarda (aunque el
  cierre todavía no haya confirmado: espera y después no encuentra la fila);
- si la sesión llegó primero, el cierre espera a que confirme y la revoca.

Entre un cierre y una sesión nueva siempre gana el cierre. Dos sesiones de la
misma cuenta no se esperan entre sí. El orden de los candados es el mismo en
todos los caminos (la cuenta, la sesión viva, la rotada), así que no se
bloquean entre ellos.

De dónde sale «la generación que vio»:

| Quién abre | La generación es la de… |
|---|---|
| Ingreso con contraseña | la fila de la cuenta de la que salió el hash que se comparó |
| Alta | la cuenta recién creada |
| Google, invitada | la cuenta leída después de validar el token de Google o el PIN |
| Código de dos pasos | la que guardó el desafío al validar la contraseña (`two_factor_challenges.session_generation`) |
| Renovación y ventana de gracia | la del token que se renueva |
| Alta de los dos pasos | la que dejó su propio cierre, y sólo si el token del pedido es de la generación vigente |

**Una generación sólo se alcanza validando la credencial de nuevo.** La
renovación conserva la del token: nunca «sube» una sesión a la generación
vigente.

### 3. Si la generación cambió mientras se abría la sesión

`IdentityService._open_session` relee la cuenta **una vez** y abre la sesión
en la generación nueva sólo si la cuenta sigue activa y la credencial
validada sigue siendo la vigente:

- contraseña: el hash guardado es el mismo que se comparó. Si cambió (una
  contraseña nueva, un reclamo), el ingreso contesta el 401 de credenciales
  inválidas;
- alta: lo mismo; si no, contesta el 409 del email ya registrado (la cuenta
  existe y ya no es de ese alta);
- Google y la invitada: alcanza con que la cuenta siga activa, porque lo que
  prueba quién entra no está guardado en la cuenta;
- el código de dos pasos no relee: el desafío deja de servir y hay que volver
  a poner la contraseña.

Con la cuenta releída se decide todo de nuevo, también si corresponde el
desafío de dos pasos (`_issue_tokens_or_challenge`): activar los dos pasos
cierra todas las sesiones, y un ingreso con contraseña que venía en camino
recibe el desafío en vez de una sesión sin código.

### 3 bis. El alta de los dos pasos

Activar los dos pasos (o cambiar de celular) cierra las demás sesiones y
abre una verificada. Las tres cosas valen sólo si el token del pedido es de
la generación vigente: la activación lo comprueba con la fila de la cuenta
tomada en su transacción (`activate_pending_secret`), el cierre es «cerrar
esa generación» y la sesión se abre en la que dejó ese cierre. Si las
sesiones se cerraron mientras llegaba el pedido, contesta 401 y no activa
nada.

Así un cierre que no toca la credencial (el reuso de un token en otro
dispositivo) no le cuesta el ingreso a quien puso bien su contraseña.

### 4. Los tokens llevan la generación

El de acceso, el de renovación, el pase de los WebSocket y el de «Ver como»
llevan el claim `gen`.

- **«Ver como»** lleva además la generación de la admin que lo pidió
  (`igen`), y vale mientras ella siga activa, siga siendo admin y no se hayan
  cerrado sus sesiones. Una consulta más por pedido, sólo en esos tokens. Uno
  emitido antes del cambio vale como de la 0.

- **Acceso** (cambia el punto 5 del ADR-0002): la cuenta ya se leía en cada
  pedido para mirar si está activa; ahora se compara también la generación.
  No suma consultas. Al cerrarse todas las sesiones de una cuenta, sus
  tokens de acceso dejan de servir en el acto, no a los 15 minutos. Cerrar
  **una** sesión (salir, rotar) no cambia: su token de acceso sigue hasta
  vencer.
- **Renovación:** un token de una generación ya cerrada contesta 401 **y
  nada más**. Todo lo de su generación ya está revocado, y lo que se abrió
  después salió de validar la credencial de nuevo. La cuenta suspendida
  sigue recibiendo su aviso de suspensión (ADR-0024, punto 8).
- **Reuso** (ADR-0002, sin cambios en la regla): un token rotado que vuelve
  fuera de la ventana, con la cuenta todavía en su generación, es robo y
  cierra todo. El cierre es «cerrar la generación del token»
  (`revoke_all_for_user(if_generation=…)`): si otro pedido ya la cerró, no se
  vuelve a cerrar lo nuevo.
- **Los tokens emitidos antes de este cambio no traen `gen` y valen como de
  la 0**, que es donde la migración deja a todas las cuentas. Nadie pierde
  la sesión por el despliegue; dejan de servir, como cualquier otro, en el
  primer cierre en bloque de su cuenta.

### 5. El ingreso que reemplaza una sesión la cierra como una rotación

`close_replaced_session` (ADR-0040) marcaba la sesión anterior del navegador
como revocada a secas. Si la respuesta de ese ingreso no llegaba, el
navegador se quedaba con la cookie anterior y su próxima renovación se
tomaba por reuso: se cerraba la cuenta en todos los dispositivos.

Ahora la cierra como una rotación, con la sesión nueva como sucesora
(`RefreshSessionRepository.supersede`). Vale la ventana de gracia del
ADR-0002, con sus mismas reglas: dentro de los 30 s y una sola vez, la
cookie anterior recibe un par nuevo, la sesión que no le llegó queda
revocada y los demás dispositivos no se tocan. Pasados los 30 s sigue siendo
reuso. Es el mismo trato, y el mismo costo, que ya tenía la renovación cuya
respuesta se pierde: dentro de esos 30 s, una copia de la cookie anterior
recibe un par nuevo una vez.

Alcance real: la ventana cubre que la app renueve dentro de los 30 s. La
cookie de acceso anterior sigue sirviendo hasta 15 minutos, así que una app
que no reintenta el ingreso y sigue con la sesión anterior renueva después y
eso sigue siendo reuso. Lo habitual, reintentar el ingreso, no cierra nada:
el reintento reemplaza otra vez la sesión anterior, que ya estaba cerrada.

## Lo que se descartó

- **Sólo un candado por cuenta** (`SELECT … FOR UPDATE` desde que se lee
  hasta que se guarda): no se puede sostener durante bcrypt sin volver a
  tomar una conexión por cada hash en curso (ADR-0040), así que el ingreso
  igual necesitaba comprobar algo al final. Y SQLite lo ignora: las pruebas
  de CI no lo habrían ejercitado.
- **Sólo el número, sin tomar la fila:** cubre el hueco ancho (el de bcrypt)
  y deja el de dos transacciones solapadas, donde ninguna ve lo de la otra.
- **Comparar el hash de la contraseña en vez de un número:** no ve los
  cierres que no cambian la contraseña (suspensión, reuso, dos pasos).
- **Guardar la generación en cada fila de `refresh_sessions`:** el token ya
  la lleva firmada y la cuenta ya se lee; otra columna no agregaba nada.
- **Rechazar el ingreso cuando la generación cambió, sin releer:** más
  simple, pero contesta «credenciales inválidas» a quien puso bien su
  contraseña.
- **Sumar Postgres al pipeline** para las pruebas de transacciones
  solapadas: son minutos de Actions en cada corrida completa. Quedan como
  las de la agenda: se saltean sin `TEST_POSTGRES_URL`.

## Consecuencias

- Después de un cierre en bloque no queda sesión ni token de antes: ni los
  que existían ni los que se estaban abriendo.
- Cambiar la contraseña desde un dispositivo ya no deja afuera, un rato
  después, al dispositivo donde se volvió a entrar.
- Cada ingreso, alta y renovación hace una consulta más (la fila de la
  cuenta, por clave primaria, en la transacción que guarda la sesión).
- `users.updated_at` cambia también con cada cierre en bloque.
- El código de la app que se rechaza porque el desafío ya no sirve queda
  gastado igual (el desafío se canjea antes de mirar la generación). Le pasa
  a una admin que cambió su contraseña entre los dos pasos: repite el
  ingreso con el código siguiente.
- El alta de los dos pasos cierra todo y contesta una sesión nueva. Un
  pedido de la misma pestaña que salga con el token anterior justo antes de
  recibir esa respuesta contesta 401 (antes ese token seguía sirviendo). Ante
  un 401 la app renueva una vez con la cookie que tenga en ese momento
  (`frontend/lib/api.ts`): si ya llegó la de la confirmación, sigue; si no,
  la admin vuelve a ingresar. Es una cuenta.
- Un ingreso, alta o entrada con Google que no logra abrir la sesión porque
  las sesiones de la cuenta se cierran dos veces seguidas en ese instante
  contesta 401 «probá de nuevo» (Google, invitada) o el error de credencial
  de siempre (contraseña, alta).
- Límites angostos que quedan, anotados por la segunda revisión:
  - si las sesiones de una admin se cierran en el instante entre activar los
    dos pasos y cerrar las demás sesiones, la confirmación contesta 401 y los
    códigos de recuperación de esa vez no se muestran; la verificación queda
    activa, la admin entra con la app y puede generar códigos nuevos;
  - un socket de «Ver como» que ya estaba abierto no se corta cuando se
    cierran las sesiones de la admin (los sockets se cortan por la cuenta
    mirada): sigue hasta vencer, 15 minutos como mucho. Los pedidos sí se
    cortan en el acto;
  - el «Ver como» de las cuentas de prueba del panel no lleva la marca de la
    admin (decisión del 2026-11-27: no son de nadie), así que tampoco su
    generación: vence a los 15 minutos, como antes.
- Límite que queda del ADR-0002: la respuesta de un ingreso o de una
  renovación que tarda más de 30 s en llegar (ver el alcance del punto 5).

## Pruebas

- `backend/tests/test_generacion_de_sesiones.py` (SQLite, corre en CI): cada
  forma de abrir una sesión, frenada después de validar la credencial y
  cruzada con un cierre completo; los tokens de antes del cambio; el token
  de una generación cerrada; la respuesta perdida del ingreso; el alta de
  los dos pasos cruzada con un cierre y con un ingreso; «Ver como» atado a
  la admin; y una prueba que mira que el candado de la generación lleve el
  `FOR SHARE` en la consulta de Postgres.
- `backend/tests/test_generacion_de_sesiones_postgres.py`: dos transacciones
  solapadas de verdad, en los dos órdenes, para guardar, rotar y la ventana
  de gracia; una tanda sin frenos; y la aplicación entera sobre Postgres. Se
  corren con `TEST_POSTGRES_URL` (ver
  [`SESION_CLOUD.md`](../reference/SESION_CLOUD.md)).
