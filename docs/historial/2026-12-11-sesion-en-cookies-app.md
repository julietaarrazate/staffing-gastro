# La sesión en cookies, parte 2: la app deja de guardar y de mandar el pase (#820)

**Pedido:** seguir con la «sesión propia de seguridad» (tablero; plan
aprobado por Julieta el 2026-12-08, [ADR-0035](../adr/ADR-0035-sesion-en-cookies.md)).
Julieta dio el ok al plan de este PR el 2026-12-11.

**Qué cambió:** para quien usa la app, nada a la vista. Por dentro:

- **La app ya no guarda ni manda el pase corto.** Antes vivía en el
  navegador (`localStorage`, clave `staffya_token`) y un script inyectado en
  la página lo podía leer. Ahora la sesión son sólo las dos cookies que el
  servidor emite desde el PR 1 y que la página no puede leer. Si quedó un
  pase guardado por la versión anterior, se borra al abrir la app
  (`frontend/lib/auth-context.tsx`: `markSessionOpen`, `restoreOnce`).
- **El `token` del contexto pasó a ser un identificador de la sesión**, sin
  valor fuera de la pestaña (`frontend/lib/api.ts`: `nuevaSesionEnCookie`).
  Las pantallas lo siguen pasando a `api` y usándolo de dependencia, así que
  ninguna cambió. Un pedido con el identificador de la sesión en curso sale
  sin `Authorization`, con la marca de la app (`X-Oido-App`) y la cuenta que
  la pestaña cree ser (`X-Oido-Cuenta`). Un pedido que quedó de una sesión
  anterior de la pestaña no sale: antes salía con el pase viejo, que seguía
  sirviendo hasta 15 minutos.
- **Si la cookie pasó a ser de otra cuenta** (otra pestaña ingresó con otra),
  el servidor contesta 409 y la pestaña arranca de nuevo, igual que cuando se
  entera por el aviso entre pestañas.
- **El chat y los avisos en vivo abren con un pase de un solo uso**
  (`frontend/lib/useWebSocket.ts`, `pedirPaseDeSocket`): se pide antes de
  cada conexión y vence en segundos. La dirección de la conexión ya no lleva
  la sesión.
- **«Ver como» no cambia:** su token es el único que la app maneja a mano,
  en la memoria de la pestaña y por `Authorization`.
- **`/auth/refresh` y `/auth/logout` llevan la marca de la app**, que el
  servidor va a exigir en el PR 3.
- **El cartel de los Términos nuevos escucha al servidor**
  (`frontend/components/TerminosNuevos.tsx`): si un pedido vuelve frenado por
  los Términos, el cartel aparece aunque `/auth/me` todavía no lo hubiera
  dicho, y al aceptar la pantalla se carga de nuevo. Con el freno apagado
  (como está hoy) no cambia nada.

**Pruebas** (en la sesión, 2026-12-11; el PR en borrador sólo corre
Security, la corrida completa de GitHub sale al marcarlo listo):

- `npm run typecheck` limpio y `npm run lint` sin errores.
- Vitest completo: 145 archivos, 1387 pruebas en verde. Las de los arreglos
  de la revisión se comprobaron sacando cada arreglo: todas fallan sin él.
- E2E simulado completo (antes de los arreglos de la revisión): 1296 en
  verde, 8 salteadas y 1 en rojo, `compu-tarjetas-inicio.spec.ts:136` (una
  medición de alto a 1920 px, ajena al ingreso), que sola pasó 3 de 3. Con
  los arreglos, los 18 archivos de E2E que tocan ingreso, salida, Términos,
  chat y «Ver como»: 134 en verde.
- Contra el backend real en local (`tools/e2e-local/`): el ensayo general dio
  239 pasos bien, 0 en rojo y 2 sin cubrir, igual que `main`; en la prueba de
  humo el paso de las cookies pasa (las dos `HttpOnly`, nada guardado en la
  página, y la sesión se renueva sola al borrar la de acceso).
- Con `FRENO_TERMINOS_ENABLED=true` en el backend local, antes y después de
  los arreglos de la revisión: al ingresar aparece el cartel, el servidor
  frena los pedidos de la pantalla de atrás, al aceptar la pantalla se carga
  de nuevo una sola vez y queda sin errores; ningún pedido lleva
  `Authorization`, el chat abre con `?ticket=` y no queda ningún token en el
  almacenamiento de la página.

**Revisión:** otro agente intentó romper el cambio y no encontró nada grave:
ningún pedido a nombre de otra cuenta, ningún bucle de recargas, y quien
tiene la app vieja entra igual. Marcó cinco detalles menores, arreglados en
este mismo PR y con prueba cada uno:

- un pedido lento de la sesión anterior, frenado por los Términos, le
  mostraba el cartel a la cuenta que entró después (`lib/api.ts`: sólo cuenta
  si la sesión sigue siendo la que pidió);
- quien había aceptado sin recarga no volvía a ver el cartel si el servidor
  lo frenaba después, y el cartel quedaba anotado por persona y no por sesión
  (`TerminosNuevos.tsx`);
- al aceptar, los botones se rehabilitaban mientras la página recargaba;
- un ingreso hecho con la salida anterior todavía sin contestar podía perder
  sus cookies cuando esa respuesta llegaba: el ingreso ahora espera a la
  salida, que tiene un tope de 12 segundos (`lib/auth-context.tsx`);
- el pedido del pase del chat no tenía tope; ahora corta a los 12 segundos y
  reintenta.

Otro agente escribió las pruebas de esos arreglos e intentó romperlos, sin
encontrar defectos. Quedaron anotados, sin tocar: si la renovación contesta
bien y el pedido del pase vuelve a dar 401, el chat queda cerrado hasta
recargar; y una renovación en vuelo de otra pestaña puede pisar un ingreso
(ya pasaba: ahora la pestaña recarga y queda en la cuenta de las cookies, sin
pedidos a nombre equivocado).

**Para publicar:**

- Con esta app publicada, el backend no puede volver a una versión anterior
  al PR 1: la app ya no sabe entrar sin las cookies.
- Las cookies son `SameSite=Lax`, así que la app tiene que estar compilada
  con la API en `api.oido.com.ar`. Mirado el 2026-12-11: la app publicada en
  `www.oido.com.ar` usa esa dirección. El valor por defecto del repo
  (`frontend/.env.production`) sigue siendo el de Render: un build sin la
  variable dejaría a todos afuera.
- Entre este PR y el PR 3 conviene dejar pasar unos días: una pestaña que
  quedó abierta con la app vieja renueva sin la marca, y el PR 3 la rechaza.

**Por qué así:** unas 30 pantallas cargan sus datos en un efecto que depende
de `token` y se lo pasan a `api`. Cambiar esa firma era tocar todas; con un
identificador opaco el cambio queda en tres archivos y las pantallas siguen
recargando sólo cuando la sesión cambia de manos. Para los Términos se
descartó no dibujar nada detrás del cartel: al ingresar, la persona llega sin
el dato y la pantalla ya pidió lo suyo, así que la recarga al aceptar hacía
falta igual.

**Queda abierto:** el PR 3 (cierre del servidor), que espera la decisión de
Julieta sobre la baja, «Arrepentirme» y soporte con los Términos sin aceptar.
Para ese PR: el arnés de pruebas (`tools/e2e-local/kit.mjs`) entra por API
leyendo el `access_token` del cuerpo, que el PR 3 deja de mandar. La prueba
de humo (`tools/e2e-local/smoke.mjs`) tiene tres pasos con el guion viejo
(documentos `authenticated`, alta con Google, buscador de direcciones), que
no son de este cambio.

**Publicado:** el 2026-12-11, con el «sí» de Julieta, después de la corrida
completa de GitHub en verde (frontend, E2E y Security; la de backend no
corre porque el PR no toca el servidor). Ese día Julieta también decidió lo
que esperaba el PR 3: con los Términos sin aceptar se puede dar de baja,
usar «Arrepentirme» y escribir a soporte (queda anotado en el tablero).
