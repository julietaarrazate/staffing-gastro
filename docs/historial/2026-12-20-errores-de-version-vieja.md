# Errores de Sentry del sábado: versión de cada error y sin ruido de versión vieja (PR por abrir) (#923)

**Pedido:** Julieta (2026-12-20): que los errores de Sentry del sábado se resuelvan de raíz.
Tanda 5 de la recorrida. Los errores: `TypeError: (0 , p.f) is not a function` en `/my-shifts`,
`/profile` y `/admin` (8), el mismo en `/shifts` (4) y `module factory is not available` en
`/search` (1), el 19 entre las 22:04 y las 22:55, sin usuarios afectados.

**Qué se vio en Sentry:** los de `/shifts` y `/search` empiezan a las 22:42, un minuto después
del merge de #916, en una sesión que venía navegando con las pestañas de abajo: desde el primer
error, cada pestaña ya visitada rompía, sin recargar (todavía no estaba #918). Encaja con una app
abierta de antes de un deploy. El último de `/my-shifts` (22:55) es otro caso: según las migas de
Sentry, la página se había cargado 17 segundos antes y `/version.json` respondió sin pedir recarga, así que esa versión era
la actual o algo servía código viejo. Sin la versión en cada evento no se puede saber cuál.

**El experimento (`deploymentId` de Next.js):** se probó en la sesión si `deploymentId` en
`next.config.ts` evita que una navegación sin recarga mezcle código de dos builds. Dos builds
(A y B, B con un cambio en un módulo que ya estaba cargado y una pantalla que lo usa), servidor
A, abrir `/terminos` con Playwright, cambiar a B en el mismo puerto y, sin recargar, navegar.
Con `next start` y con el Worker de OpenNext (`wrangler dev`), con y sin `deploymentId`:

- ir a una ruta que no estaba precargada, precargarla después del deploy, `router.refresh()`, o
  cambiar sólo la query: **las dos variantes recargan la página completa** y muestran la versión
  B, sin error. Next 16.5 ya compara el id del build que viene en cada respuesta y, si es otro,
  recarga en vez de mezclar;
- ir a una ruta precargada antes del deploy: **las dos variantes** la muestran con lo precargado
  de A, sin recargar ni romper; la ruta siguiente, precargada ya desde B, recarga.

`deploymentId` sólo agrega `?dpl=` a los archivos y un encabezado con el id: no cambió nada
visible, así que **no se incorporó** (no hay ADR). Tampoco se activó la «skew protection» de
OpenNext para Cloudflare (sirve los archivos del build anterior durante un tiempo): necesita
credenciales de la API de Cloudflare en el build y lo decide Julieta. No se pudo reproducir en
local el `m.f is not a function` de producción.

**Qué cambió:**
- Sentry del navegador lleva `release` = el commit del build (`NEXT_PUBLIC_BUILD_ID`, el mismo de
  `/version.json`), en `frontend/lib/sentry-client.ts`: cada error dice de qué versión viene.
- La pantalla de error ya no manda a Sentry un error cuando sabe que la app es de una versión
  vieja y se va a recargar (es ruido; la recarga lo arregla). Los de la versión actual se
  mandan siempre, también los de carga que recargan (se espera a que salgan antes de recargar).
  Si es de una versión vieja pero no puede recargar (ya lo hizo hace menos de 30 s), se manda.
  Decisión pura en `debeReportarError` (`frontend/lib/recarga-por-error.ts`); el flujo, en
  `frontend/lib/use-recarga-por-error.ts`, que ahora usan `app/error.tsx` y `app/global-error.tsx`
  (antes cada uno tenía su copia, y `global-error.tsx` no reportaba).
- La recarga de #918 sigue igual de red de seguridad; un error de carga ahora espera la consulta
  a `/version.json` (un pedido) antes de recargar, para saber si reportarlo.
- `docs/reference/INCIDENTES.md`: cómo distinguir con el `release` un error de versión vieja de
  uno real.

**Queda abierto:** si con `release` aparecen errores de la versión actual (como el de las 22:55),
son un bug a investigar con su versión. Subir los source maps a Sentry daría el archivo y la
línea (pide un token de Sentry en el build). La «skew protection» de OpenNext, si Julieta quiere.

## Después de la revisión

- `/version.json` se pide con un tope de 3 s (`TOPE_VERSION_MS`): con señal floja el pedido podía quedar colgado y la pantalla de error no recargaba ni reportaba. Vencido el tope se toma como «no se sabe»: un error de carga recarga igual y se reporta.
- Si el error pasa antes de que arranque Sentry (arranca diferido, hasta unos 4 s después de cargar), la pantalla de error lo arranca antes de reportar; `startSentry` sólo inicia una vez.
- Tests nuevos: pedido colgado, error de carga con versión vieja y error de carga sin saber la versión.
