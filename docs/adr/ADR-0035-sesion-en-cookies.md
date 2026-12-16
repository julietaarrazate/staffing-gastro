# ADR-0035 — La sesión en cookies que la página no puede leer

**Estado:** aceptado (Julieta, 2026-12-08), en tres PRs (ver «Cómo se
publica») · **Fecha:** 2026-12-08 ·
**Origen:** «Sesión propia de seguridad» del
[tablero de la beta](../planning/BETA_TABLERO.md). Completa lo que empezó
TECH_DEBT S1 (el refresh token en cookie `HttpOnly`).

## Contexto

Antes de abrir la beta quedaban cuatro cosas del ingreso:

1. **El pase corto (access token, 15 minutos) vivía en `localStorage`** y
   viajaba en `Authorization`. Un script inyectado en la página lo podía
   leer y llevárselo. La llave larga (refresh token, 30 días) ya estaba en
   una cookie `HttpOnly` desde S1.
2. **El chat y los avisos en vivo llevaban ese token en la dirección** de la
   conexión (`?token=`): queda en historiales y registros de quien esté en
   el medio. El handshake de un WebSocket además no pasa por CORS, así que
   una página ajena puede abrirlo.
3. **Pasar el token a una cookie abre otro problema:** una cookie la adjunta
   el navegador solo, también en un pedido armado por otro sitio. Hace falta
   distinguir los pedidos de la app de los falsificados.
4. **Los términos nuevos sólo frenaban en pantalla.** `/auth/me` avisaba que
   faltaba aceptar y la app mostraba el cartel, pero el servidor dejaba
   operar a quien no había aceptado.

## Decisión

### 1. Los dos tokens, en cookies `HttpOnly`

`staffya_access` (15 minutos, `Path=/api/v1`) se suma a `staffya_refresh`
(30 días, `Path=/api/v1/auth`). Las emite todo lo que abre o renueva una
sesión y las borra `/auth/logout`
(`backend/app/modules/identity/api/session_cookies.py`).

Las dos van con **`SameSite=Lax`**. La app (`www.oido.com.ar`) y la API
(`api.oido.com.ar`) son el mismo sitio: el navegador las manda entre ellas y
no las manda en pedidos armados desde otro sitio. La de renovación iba con
`SameSite=None`, de cuando el frontend y el backend vivían en sitios
distintos.

### 2. La cookie sola no autentica

La única puerta por la que pasa todo pedido autenticado
(`get_authenticated_session`, en `identity/api/dependencies.py`) tiene dos
caminos y nunca los mezcla:

- **Con `Authorization: Bearer`**, vale ese token. Lo puso quien armó el
  pedido, no el navegador, así que no hay nada que falsificar. Es el camino
  de «Ver como» y de lo que no es un navegador. Si el header viene, la cookie
  no se mira aunque esté: un header inválido es 401.
- **Con la cookie**, el pedido tiene que traer además:
  - **la marca de la app** (`X-Oido-App`). Un sitio ajeno no puede ponerla
    sin que el navegador pregunte antes (preflight de CORS), y esa pregunta
    sólo la pasan los orígenes de `CORS_ORIGINS`. Una navegación directa a
    una dirección de la API tampoco la lleva. Sin la marca el pedido cuenta
    como **sin credenciales** (401);
  - **un origen permitido** (`Origin`). Si viene y no es de `CORS_ORIGINS`,
    403. En un pedido que cambia algo (todo lo que no es `GET`, `HEAD` u
    `OPTIONS`) es obligatorio.

Vale para lecturas y escrituras a propósito: hay lecturas que escriben (abrir
una conversación marca los mensajes como leídos), y así un endpoint nuevo
queda cubierto solo.

### 3. La pestaña dice de qué cuenta cree ser

La cookie es una sola para todo el navegador. Si una pestaña quedó mostrando
la cuenta A y otra ingresó como B, los pedidos de la primera saldrían a
nombre de B. La app manda el id de su cuenta en `X-Oido-Cuenta` (no es un
secreto); si no coincide con la sesión de la cookie, el servidor responde
**409 `session_account_mismatch`** y la pestaña se reinicia. El frontend ya
se entera por el evento `storage`; esto cubre la ventana hasta que llega.

### 4. Los WebSocket abren con un pase de un solo uso

`POST /auth/ws-ticket` (con la sesión) devuelve un pase firmado que **vence
en 30 segundos y se gasta al usarlo**. La app lo pide justo antes de
conectarse y lo manda en `?ticket=`. El pase lleva lo que el socket necesita
saber de la sesión: si pasó por los dos pasos, si es un «Ver como» y cuándo
vence la sesión que lo pidió, para que el socket se siga cortando en ese
momento (PRI-04).

El handshake rechaza además un `Origin` que no sea de `CORS_ORIGINS`.

Qué pases ya se usaron se recuerda **en la memoria del proceso**
(`identity/infrastructure/used_ticket_registry.py`, detrás del puerto
`UsedTicketRegistry`). Alcanza porque el backend corre en una sola instancia
y los sockets abiertos también viven ahí.

### 5. «Ver como» no cambia

Sigue siendo por pestaña y de sólo lectura (PRI-09). Su token nunca va a una
cookie: vive en la memoria de la pestaña de la admin y viaja en
`Authorization`. Si fuera una cookie, todas las pestañas del navegador
pasarían a ser de la persona mirada. Pedir el pase del WebSocket es lo único
que no es una lectura y le está permitido (`get_ws_ticket_session`): no
cambia nada de la cuenta, y el chat y los avisos sólo llegan por el socket.

### 6. Los términos frenan también en el servidor

*(Desde el PR 3, 2026-12-11, está prendido siempre y sin interruptor: ver
la actualización al final de este punto. Lo que sigue cuenta cómo salió en
el PR 1.)*

**Construido y apagado** (`FRENO_TERMINOS_ENABLED`, por defecto `false`;
recomendado el 2026-12-08 y aceptado por Julieta el 2026-12-09). La app publicada pide los datos de la
pantalla antes de mostrar el cartel: con el freno prendido esos pedidos dan
403 y la pantalla de atrás queda en «No pudimos cargar · Reintentar», también
después de aceptar (probado el 2026-12-08). Se prende en el PR 3, cuando ya
esté publicada la app que no carga nada detrás del cartel. Apagado, el
servidor informa (`/auth/me`) y frena sólo el cartel, como hasta ahora.

Prendido, `get_current_user` responde **403 `terms_acceptance_required`** a quien no
aceptó la versión vigente, en todo. Lo que sí puede: ver su cuenta
(`/auth/me`, donde se entera), aceptar (`POST /auth/terms/accept`) y salir.
Los sockets tampoco le abren. Mismas excepciones que el cartel: la admin que
mira con «Ver como» (aceptar es de la persona) y las cuentas que no son de
nadie, que son las invitadas y las de prueba del panel. Las de prueba se
abren con «Ver como» sin la marca de sólo lectura, así que identity las
reconoce por su email, igual que a las invitadas (`TEST_ACCOUNTS` pasó de
admin a identity).

Una aceptación no se deshace, así que quién ya aceptó la versión vigente se
recuerda en la memoria del proceso por (cuenta, versión): la base se consulta
sólo por quien todavía no aceptó. Se anota al leer la constancia de la base o
al crear la cuenta, nunca al aceptar desde la app (ahí se lee en el pedido
siguiente).

**Decidido por Julieta el 2026-12-11:** con los términos sin aceptar la
persona puede, además de aceptar y salir, **ver su plan, darlo de baja,
usar «Arrepentirme» y escribir a soporte** (por donde también se pide borrar
la cuenta: la app no tiene un botón para eso). Son derechos que no dependen
de aceptar un texto nuevo; queda para confirmar en la consulta legal. En el
servidor son excepciones explícitas (`get_current_user_allow_pending_terms`,
`require_roles(..., allow_pending_terms=True)`): `GET /subscription`,
`GET /subscription/plans`, `POST /subscription/cancel-renewal`,
`POST /subscription/withdraw` y lo del dueño de un ticket en `/support`.
La excepción no vale para la admin, que en esas rutas de soporte ve los
tickets de los demás: sin aceptar sigue frenada, en el servidor y en el
cartel.
Pagar, elegir plan y todo lo demás siguen frenados. Una prueba recorre las
rutas y falla si aparece una excepción que no está en la lista
(`tests/test_freno_terminos_excepciones.py`). En la app, el cartel suma los
dos enlaces y no tapa `/support` ni `/subscription`; al salir de ahí vuelve.

**Actualización 2026-12-11 (PR 3):** el freno quedó prendido siempre y se
quitó `FRENO_TERMINOS_ENABLED`. Si hiciera falta apagarlo, es un revert.

**Actualización 2026-12-14:** aceptar los términos tiene su puerta propia
(`get_current_user_to_accept_terms`: sesión y dos pasos, sin freno de
términos para ningún rol). Compartía la de soporte y el plan, que a la admin
le deja el freno puesto: una admin con los términos pendientes recibía 403
en su propio «Acepto» y no salía del cartel
([historial](../historial/2026-12-14-admin-acepta-terminos.md)). Una prueba
exige que esa puerta la use sólo `POST /auth/terms/accept`.

## Cómo se publica

El servidor (Render) y la app (Cloudflare) se publican por separado, y hay
celulares con la app instalada que tardan en tomar la versión nueva. Por eso
va en tres PRs:

1. **Servidor, compatible con lo viejo y lo nuevo.** Emite y acepta las
   cookies, suma la marca, el origen, el pase y el freno de términos (este
   último apagado). El
   access token sigue viajando además en el cuerpo de la respuesta y
   `?token=` sigue abriendo los sockets.
2. **App.** Deja de guardar y de mandar el token, manda la marca y la cuenta,
   abre los sockets con el pase, y no carga nada detrás del cartel de
   términos (o lo recarga al aceptar).
3. **Servidor, cierre.** El access token deja de viajar en el cuerpo
   (salvo el de «Ver como») y `?token=` deja de abrir sockets. `/auth/refresh`
   pasa a pedir también la marca. `/auth/logout` no (corregido en la
   revisión del PR 3): una pestaña con la app anterior al PR 2 no manda la
   marca, y si salir le diera 401 la persona creería que cerró la sesión con
   las cookies todavía puestas; a salir le alcanza con el chequeo de origen.
   Se prende el freno de términos (y se quita el interruptor).

## Qué se descartó

- **El token de la cookie repetido en un header** (doble envío). La marca
  fija alcanza: lo que frena al sitio ajeno es que no puede mandar un header
  propio sin pasar por CORS, no el valor del header.
- **Autenticar el WebSocket con la cookie.** El navegador la mandaría sola
  en el handshake, que no pasa por CORS: quedaría todo apoyado en el chequeo
  de `Origin`. El pase además sirve igual para «Ver como», que no tiene
  cookie.
- **Guardar los pases en la base.** Una tabla y una escritura por cada
  conexión, para algo que vive 30 segundos.
- **Llevar en el token qué versión de los términos se aceptó.** Obligaba a
  reemitir la sesión al aceptar y a tocar las cuatro emisiones de tokens.
- **Frenar por los términos sólo lo que cambia algo.** El cartel tapa toda
  la app; el servidor hace lo mismo.

## Consecuencias

- **Una copia de la app en otro dominio no puede ingresar contra esta API.**
  `CORS_ORIGINS` todavía lista `oido-frontend.julietaarrazate.workers.dev`:
  desde ahí las cookies no viajan. Es a propósito (decisión de Julieta,
  2026-12-08); las vistas previas por PR, si se prenden, necesitan su propio
  backend o un subdominio de `oido.com.ar`.
- **Un subdominio de `oido.com.ar` en manos de otro** podría plantarle a
  alguien una cookie de sesión suya (el nombre no lleva `__Host-`, que no
  sirve para la de renovación por su `Path`). No podría actuar como la
  víctima: la haría operar dentro de la cuenta del atacante. Hoy todos los
  subdominios son de Oído; si alguna vez se delega uno a un tercero, hay que
  revisarlo antes.
- **Salir borra las dos cookies aunque la de renovación ya no valga**: la
  página no puede borrarlas, y la de acceso seguiría sirviendo hasta vencer.
- **Si la API pasara a servirse desde el mismo origen que la app**, el
  navegador deja de mandar `Origin` en las lecturas (no rompe nada: sólo es
  obligatorio en lo que cambia algo).
- **Con más de una instancia del backend** el registro de pases usados deja
  de ser exacto: un pase usado en una instancia se podría repetir en otra
  durante sus 30 segundos. Ese día pasa a un almacén compartido (va con R4).
- **Hasta el PR 3 los términos los siguió frenando sólo el cartel**: quien
  llamara a la API por fuera de la app podía operar sin haber aceptado.
  Cerrado el 2026-12-11.
- **Lo que no es un navegador saca el token de la cookie.** Desde el PR 3 el
  cuerpo de la respuesta no lo trae, así que las pruebas del backend
  (`tests/conftest.py::access_token_of`) y el arnés local
  (`tools/e2e-local/kit.mjs::accessTokenFrom`) lo leen del `Set-Cookie` y lo
  mandan por `Authorization`. Un navegador no puede hacer eso: la cookie es
  `HttpOnly`.
- **Una pestaña con la app anterior al PR 2** renueva sin la marca y recibe
  401: ve «Tu sesión venció», y al ir al ingreso la app se recarga sola con
  la versión nueva (`ActualizadorVersion`).
- **El texto de `/privacidad`** («una cookie propia») no se toca ahora: se
  corrige junto con PRI-07, en una sola subida de la versión legal.

## Nota del 2026-12-16: el alta también abre la sesión

Desde [ADR-0040](./ADR-0040-alta-con-sesion-y-tope-de-hashes.md),
`POST /auth/register` deja las mismas dos cookies que `POST /auth/login`, con
la misma función (`session_cookies.py`), y contesta el mismo cuerpo. No hay
una segunda forma de abrir una sesión: es el mismo camino, llamado desde un
lugar más. El freno de términos no cambia (el alta ya los exige aceptados) y
el segundo paso tampoco (el alta pública no crea cuentas admin).
