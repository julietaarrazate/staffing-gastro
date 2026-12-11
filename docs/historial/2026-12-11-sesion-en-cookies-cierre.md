# La sesión en cookies, parte 3: el servidor cierra lo viejo y frena los términos (#823)

**Pedido:** cerrar la «sesión propia de seguridad» del tablero
([ADR-0035](../adr/ADR-0035-sesion-en-cookies.md), PR 3 de 3). Julieta dio el
ok al plan el 2026-12-11 y decidió ese día qué puede hacer quien no aceptó
los términos nuevos.

**Qué cambió en el servidor:**

- **Ningún token viaja en el cuerpo de una respuesta.** Ingresar, entrar de
  invitado, Google, renovar y los dos pasos contestan sólo con las cookies
  (`SessionResponse`, antes `TokenResponse`, en
  `identity/api/schemas.py`). El único token que sigue en un cuerpo es el de
  «Ver como».
- **El chat y los avisos abren sólo con el pase de un solo uso.** `?token=`
  dejó de abrir sockets (`get_current_ws_session`).
- **Renovar pide la marca de la app** (`require_app_request`, en
  `app/core/origin.py`): sin ella, 401 y las cookies no se tocan. **Salir
  no**: sigue con el chequeo de origen de siempre, para que una pestaña con
  la app vieja pueda cerrar la sesión de verdad.
- **El freno de términos quedó prendido siempre** y se quitó
  `FRENO_TERMINOS_ENABLED`. Quien no aceptó la versión vigente recibe 403 en
  todo y no abre sockets.
- **Lo que se puede sin aceptar** (decisión de Julieta): ver el plan, darlo
  de baja, arrepentirse y soporte, además de aceptar y salir. Son excepciones
  explícitas (`get_current_user_allow_pending_terms`,
  `require_roles(..., allow_pending_terms=True)`); pagar y elegir plan siguen
  frenados. La app no tiene un botón para borrar la cuenta: eso se pide por
  soporte, que queda abierto. La excepción no vale para la admin: en soporte
  su rol abre los tickets de los demás, así que sin aceptar sigue frenada.
- **La pieza que evita duplicados tiene su variante** (`app/core/idempotency.py`):
  `idempotent` resuelve la sesión con el freno puesto, así que abrir un ticket
  o mandar un mensaje a soporte se frenaban igual aunque la ruta estuviera
  exceptuada. Lo encontró la comprobación contra el servidor real en local.
  Soporte usa `idempotent_allow_pending_terms`; el resto, la de siempre.

**Qué cambió en la app:** el cartel de los Términos nuevos
(`frontend/components/TerminosNuevos.tsx`) suma «escribir a soporte» y, para
comercios, «ver tu plan para darlo de baja o arrepentirte». En `/support` y
`/subscription` el cartel no tapa; al salir de ahí vuelve. A la admin no le
ofrece esos enlaces y el cartel la tapa también ahí. De paso se arregló una
carrera que ya estaba: si el rechazo del servidor llegaba antes de que el
cartel empezara a escuchar, el cartel no aparecía (`api.ts` lo anotaba pero
nadie lo leía al montar).

**Lo que no es un navegador:** las pruebas del backend y el arnés local
entraban leyendo el token del cuerpo. Ahora lo sacan de la cookie
(`tests/conftest.py::access_token_of`, `tools/e2e-local/kit.mjs::accessTokenFrom`,
`bootstrap_admins.py`).

**Pruebas (2026-12-11):**

- Backend, suite completa en local: 2207 pasan, 1 falla y 1 salteada. La
  que falló (`test_origen_alta.py`) leía el `access_token` del cuerpo: se
  corrigió y su archivo pasa (14 de 14); la suite completa no se repitió en
  local después de eso, corre en GitHub. Las pruebas que entraban leyendo el
  token del cuerpo o abrían sockets con `?token=` se adaptaron (19 archivos)
  y hay un archivo nuevo, `tests/test_freno_terminos_excepciones.py` (48
  casos), que recorre las rutas y falla si aparece una excepción al freno
  que no está en la lista.
- Frontend: tipos y lint sin errores; unitarias 1405 de 1405; E2E del
  cartel (`e2e/terminos-nuevos.spec.ts`) 7 de 7, repetido cinco veces. La
  suite E2E completa corre en GitHub al marcar el PR listo.
- Contra el servidor real en local (`tools/e2e-local/`), con una cuenta de
  comercio y una de trabajador con los términos sin aceptar: 27 pasos, todos
  bien (el ingreso no trae token; el cartel y sus enlaces por rol; Mi plan y
  soporte cargan; se abre un ticket; baja y arrepentimiento no los frenan los
  términos; pagar y Mis turnos sí; ningún socket con `?token=`; renovar sin
  la marca 401; al aceptar recarga sin errores y los avisos abren con el
  pase). Aparte: salir sin la marca da 204, borra las dos cookies y la
  cookie vieja deja de renovar; salir desde un origen ajeno, 403.
- Ensayo general: 232 pasos bien y 7 en rojo en la corrida completa, los 7
  de los escenarios A y B porque el backend local se había relanzado sin
  `VERIFICACION_OBLIGATORIA` ni `RECONFIRMACION_ENABLED` (error de la
  corrida, no del cambio); repetidos A y B con esas dos variables, 61 bien y
  0 en rojo.
- Capturas del cartel en claro y oscuro, celular y compu, miradas.
- En GitHub, la primera corrida completa dio 1297 E2E bien y 1 en rojo:
  `e2e/compu-tarjetas-buscar.spec.ts`, el chip «Fin de semana» de `/map`. No
  era del cambio: el spec armaba los turnos «mañana» y un viernes eso ya es
  sábado. Se corrigió acá con el reloj fijo en un jueves (`AHORA_JUEVES`),
  como los demás specs que dependen del día.

**Revisión:** otro agente revisó el cambio intentando romperlo. Encontró, y
quedó arreglado en este PR:

- Una admin con los términos sin aceptar podía leer, responder y cerrar
  tickets ajenos por las rutas compartidas de soporte. Ahora la excepción no
  vale para la admin, en el servidor y en el cartel.
- «Cerrar sesión» desde una pestaña con la app anterior al PR 2 recibía 401
  y no cerraba nada (la persona creía que había salido). Salir volvió a
  pedir sólo el origen.
- El contrato del frontend (`frontend/e2e/contrato/respuestas.json`) seguía
  con `access_token`: regenerado.
- Textos que el código ya no cumplía (`docs/reference/API.md`, el comentario
  de `frontend/lib/two-factor.ts`, el ADR, `SECURITY.md`).

Sin hallazgos en: tokens en el cuerpo o en logs, caminos para abrir un
socket sin pase, el árbol de dependencias de las once rutas exceptuadas, la
diferencia entre `get_current_user` y su variante, y el cambio de
`idempotency.py` (mismo comportamiento ante error, repetición y otro
cuerpo).

**Por qué así:** el freno sin interruptor es lo que pedía el ADR (si falla,
se revierte el PR). Las excepciones van por una dependencia aparte y no por
una lista de rutas dentro del freno, para que un endpoint nuevo quede frenado
solo: abrir uno es un cambio a la vista, y hay una prueba que falla si
aparece una excepción que no está anotada.

**Para quien tenga la app abierta desde antes del PR 2:** al renovar sin la
marca recibe 401 y ve «Tu sesión venció»; al ir al ingreso la app se recarga
sola con la versión nueva. Salir le sigue funcionando. No hizo falta un aviso aparte: la app ya se
recarga al abrirla, al volver después de 15 minutos y al cambiar de pantalla.

**Queda abierto:** confirmar las excepciones del freno en la consulta legal.
