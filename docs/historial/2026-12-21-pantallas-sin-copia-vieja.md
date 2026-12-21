# Pantallas sin copia vieja después de publicar: el «Algo salió mal» del panel (#934)

**Pedido:** Abril vio errores en el panel de administrador (2026-12-21) y pidió arreglarlos.

**Qué pasaba:** después de publicar una versión, al entrar a una pantalla ya visitada salía
«Algo salió mal», y «Probar de nuevo» volvía a fallar. En Sentry: `TypeError: (0 , r.f) is not a
function` (STAFFYA-BACKEND-W y -Y), 16 veces entre el 19 y el 20, en `/admin`, `/admin/seguridad`,
`/admin/en-vivo`, `/admin/verificacion`, `/admin/leads`, `/admin/herramientas`, `/profile`,
`/profile/settings` y `/my-shifts`. No era del panel: le pasa a cualquier pantalla.

**La causa:** OpenNext manda el HTML de cada pantalla y los datos de navegación interna (RSC) con
`Cache-Control: s-maxage=31536000, stale-while-revalidate=2592000`. El navegador ignora el
`s-maxage` pero sí usa el `stale-while-revalidate`: durante 30 días puede mostrar la copia que
tenía guardada mientras pide la nueva por detrás. Tras un deploy esa copia es de la versión
anterior y nombra archivos de código de esa versión (guardados un año, `immutable`), así que la
app termina dibujando una pantalla vieja; si el código cambió entre las dos, se rompe. Lo que lo
delató: los eventos del 20 a la noche llevaban el `release` del commit en producción (`ca7d2c3`),
pero corrían un archivo (`0dg8b1f-gj1sn.js`) que ese build no tiene (404 en producción).

**Cómo se comprobó:** dos builds detrás de un mismo servidor que cambia cuál «está publicado», una
API simulada y un Chromium sin interceptar pedidos (interceptar apaga la caché del navegador). La
versión vieja lleva una marca en Seguridad. Con la cabecera de producción, con la versión nueva ya
publicada la pestaña vuelve a dibujar la Seguridad **vieja** (2 de 4 visitas); con
`private, no-cache`, nunca (0 de 4). Con `next start` solo no pasa: Next manda `s-maxage` sin
`stale-while-revalidate`, por eso la E2E no lo veía.

**Qué cambió:**
- `frontend/cloudflare/paginas-al-dia.mjs` (nuevo, con tests) envuelve el handler de OpenNext en
  `frontend/cloudflare/worker.mjs`: toda respuesta HTML o RSC que salga con `s-maxage` o
  `stale-while-revalidate` pasa a `Cache-Control: private, no-cache` (el navegador pregunta
  siempre antes de usarla). No toca `/_next/static` ni los demás assets, ni lo que no es pantalla,
  ni la caché corta de `/turno/[id]`. Medido en el build real (`npm run cf:build` + `wrangler
  dev`): HTML y RSC (entero, `/_tree` y por segmento) salen con `private, no-cache`.
- «Probar de nuevo» (`app/error.tsx`, `app/global-error.tsx`) recarga la página entera siempre,
  en vez del `reset` de Next, que vuelve a dibujar con lo que ya está en memoria
  (`recargarPagina` en `lib/use-recarga-por-error.ts`; el hook ya no devuelve nada).
- `docs/reference/INCIDENTES.md`, `DEPLOY.md` y `MAPA_DEL_CODIGO.md` al día.

**Por qué así:** `no-cache` y no `no-store`, para no sacar las pantallas de la caché de
«atrás/adelante». En el Worker y no en `headers()` de `next.config.ts`, porque la cabecera la
pone OpenNext después de Next. No suma pedidos al Worker: con la regla anterior el navegador ya
pedía la copia nueva por detrás en cada visita. La recarga por versión (#918, #927) queda como
segunda red: no ataja este caso porque la app sí es la nueva.

**Queda abierto:** OpenNext no contesta 304 (con `If-None-Match` devuelve 200 con el cuerpo
entero); son respuestas de pocos KB, no se tocó. Después de publicar, comprobar en producción:
`curl -sI https://www.oido.com.ar/login | grep -i cache-control` tiene que decir
`private, no-cache`.
