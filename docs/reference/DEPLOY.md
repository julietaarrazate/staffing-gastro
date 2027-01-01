# DEPLOY.md — Despliegue y entornos (arquitectura técnica)

> Cómo llega Staffya a producción. Amplía
> [ARCHITECTURE.md](../foundation/ARCHITECTURE.md#deploy). Arranque local en
> `backend/README.md` y `frontend/README.md`.

## Topología

| Componente | Plataforma | Trigger |
|------------|-----------|---------|
| **Backend** (FastAPI) | **Render** (contenedor Docker, región `ohio`) | auto-deploy desde `main` |
| **Frontend** (Next.js) | **Cloudflare Workers** (desde 2026-10-19; ver sección abajo) | deploy del Worker `oido-frontend` |
| **DB** (PostgreSQL) | **Neon** (serverless, `aws-us-east-2`) | connection string manual en Render, **no** gestionada por `render.yaml` (ver comentario en el propio archivo) |

Config declarativa en `render.yaml` (raíz del repo).

## Backend en Render

- **Runtime Docker**, `backend/Dockerfile` (Python 3.11 slim). Contexto
  `./backend`; instala `requirements.txt` y copia la app.
- **Comando de arranque** (secuencia, `CMD` del Dockerfile):
  1. `python -m scripts.migrar` — aplica migraciones, como `alembic upgrade
     head` (ver [DATABASE.md](./DATABASE.md)). Si la base está en una migración
     que esta versión no conoce (se volvió atrás), no la toca, avisa en el log y
     deja arrancar ([ADR-0052](../adr/ADR-0052-volver-atras-con-la-base-migrada.md)).
     Si a la base le falta una tabla o una columna que la app usa, no arranca.
  2. `python -m scripts.startup_seed` — **seed demo idempotente** si
     `SEED_DEMO_DATA=true` (comercios/trabajadores/turnos de prueba, para poder
     usar la app sin registrarse).
  3. `uvicorn app.main:app --host 0.0.0.0 --port 8000`.
- **Healthcheck:** `GET /health` (`healthCheckPath: /health`). No toca la base
  a propósito. Para saber si la base contesta está `GET /health/db` (abajo),
  que **no** se usa como chequeo de Render.

### Variables de entorno (Render)

| Var | Origen | Nota |
|-----|--------|------|
| `DATABASE_URL` | Manual (`sync: false` en `render.yaml`) | Connection string de **Neon**, cargada a mano en el dashboard — `render.yaml` nunca la sobrescribe; se normaliza a `+asyncpg` en `config.py` |
| `JWT_SECRET_KEY` | `generateValue: true` | generado por Render, **no** en el repo |
| `ENVIRONMENT` | `production` | |
| `DEBUG` | `"false"` | |
| `CORS_ORIGINS` | `https://oido.com.ar,https://www.oido.com.ar` (el frontend en Cloudflare Workers; ver `render.yaml`) | sin `localhost` |
| `SEED_DEMO_DATA` | `"false"` | **APAGADO** desde 2026-10-22 (estuvo prendido a propósito del 2026-09-22 a esa fecha; runbook más abajo): sembraba ~26 cuentas demo con contraseña pública en la base real. Las fotos de las 4 cuentas invitado/prueba **no** cuelgan de este flag — corren siempre, ver `scripts/startup_seed.py` |
| `ADMIN_EMAILS` | (opcional) | promueve admins al bootstrap |
| `RESEND_API_KEY` | Manual (`sync: false`) | **Sin esta clave no sale NINGÚN email.** Ver runbook "Prender el email transaccional" |
| `GEMINI_API_KEY` | Manual (`sync: false`) | Sin ella, `POST /shifts/parse-text` y los asistentes responden 503. **Ojo también con el MODELO**, no sólo con la clave: ver nota abajo |
| `GEMINI_MODEL` | Manual (`sync: false`), opcional | Vacío = default del código (`gemini-3.5-flash-lite`). Se setea para migrar de modelo sin deploy — ver "Migrar de modelo" abajo |
| `GEMINI_FALLBACK_MODELS` | Manual (`sync: false`), opcional | Modelos de reserva separados por coma. Vacío = default del código (`gemini-3.6-flash,gemini-3-flash`). Se usan si el principal da 429 por cupo del día o 404 |
| `ASSISTANT_DAILY_LIMIT_PER_ACCOUNT` | Opcional | Consultas por día por cuenta en cada asistente. Default 20 |
| `GEMINI_DAILY_LIMIT_PARSE_TEXT` · `_ASISTENTE` · `_TRABAJADOR` · `_SOPORTE` | Opcionales | Topes diarios de llamadas a Gemini de toda la app (día de Argentina), uno por función para que agotar uno no apague los otros. Defaults (desde el 2026-12-19): `PARSE_TEXT` 200 ("Describí el turno" del comercio), `ASISTENTE` 100 (asistente del comercio), `TRABAJADOR` 120 (asistente del trabajador), `SOPORTE` 30 (sugerencia del admin); suman 450, debajo de las 500/día del modelo principal. Al llegar, esa función responde "probá en un rato". `0` = sin tope. Si se pasa a un plan con más cupo, se suben desde el panel de Render |
| `EMAIL_FROM` | Manual (`sync: false`) | Default del código: `onboarding@resend.dev` — dominio de prueba de Resend, sólo entrega a la casilla dueña de la cuenta |

| `PASSWORD_HASH_CONCURRENCY` · `_QUEUE` · `_MAX_WAIT_SECONDS` · `_LOGIN_RESERVE` · `_RETRY_AFTER_SECONDS` | Opcionales | Tope de hashes de contraseña a la vez ([ADR-0040](../adr/ADR-0040-alta-con-sesion-y-tope-de-hashes.md)). Sin cargar valen los de medio núcleo (Starter): `1`, `7`, `6`, `2`, `5`. **En el plan Free** van `PASSWORD_HASH_QUEUE=2` y `PASSWORD_HASH_LOGIN_RESERVE=1` (los otros tres, igual): **ya están cargadas en Render** (2026-12-17) y se borran al pasar a Starter (trámite del 2026-12-31 en [PENDIENTE_OPERATIVO.md](./PENDIENTE_OPERATIVO.md)). Son valores iniciales de laboratorio, no capacidad certificada. `_LOGIN_RESERVE` no va en `0` (deja al ingreso sin lugar asegurado). Si en Render un hash tarda más de unos 0,6 s, bajar `_QUEUE` |
| `HEALTH_DB_TIMEOUT_SECONDS` | Opcional | Cuánto espera `/health/db` a la base antes de contestar 503. Default `5`. Con Neon dormida el primer pedido tarda más que uno normal: medirlo con la ruta publicada antes de bajarlo |

> **Credenciales:** nunca en el repo ni en el chat; siempre env vars en
> Render/Vercel. Si se filtran, revocar. Ver [SECURITY.md](./SECURITY.md).

### `/health/db`: ¿contesta la base? ¿sigue andando el reloj? (ADR-0040)

`GET https://api.oido.com.ar/health/db` hace un `SELECT 1` con tiempo máximo
y mira si el reloj interno (el scheduler: recordatorios, ausencias, cierres)
dio señales cuando dijo que las iba a dar. Contesta
`200 {"status":"ok","database":"ok","scheduler":"ok"}`, o `503` con
`"status":"unavailable"` y la parte que falla: `"database":"unavailable"` o
`"scheduler":"stopped"` (desde el 2026-12-23). El resultado de la base se reusa
30 s; `scheduler` sale sólo donde el reloj corre (producción).

- **Es para un monitor externo, no para Render.** `healthCheckPath` sigue en
  `/health`: Render lo consulta cada pocos segundos y, si mirara la base, un
  hipo de Neon reiniciaría el servicio.
- **Cada consulta despierta a Neon**, que en el plan gratis se suspende a los
  5 minutos sin uso y tiene un cupo mensual de cómputo. El monitor va **cada
  30 minutos como máximo** (estimado: unas 30 horas de cómputo al mes de las
  100 del plan; cada 5 minutos no la dejaría dormir nunca). Si el cupo
  aprieta, cada hora.
- El monitor tiene que entrar por `api.oido.com.ar` (pasa por Cloudflare); la
  dirección de Render contesta 403 a todo menos `/health`.
- Un 503 aislado justo después de un rato sin uso puede ser Neon
  despertando: configurar el monitor para avisar recién al segundo fallo
  seguido.

## Frontend en Vercel (retirado el 2026-10-19)

**Ya no sirve producción.** El 2026-10-19 se desconectó Git del proyecto
`staffing-gastro` y después se lo pausó; también se sacaron sus dominios. El
proyecto queda guardado, sin borrar. `FRONTEND_URL` y `CORS_ORIGINS` ya no
nombran `staffing-gastro.vercel.app`. Lo que sigue describe cómo funcionaba,
por si hubiera que volver.

**La configuración del repo para Vercel se sacó el 2026-11-16** (Vercel está
retirado): ya no existen `frontend/vercel.json` ni
`frontend/scripts/vercel-ignore-build.sh`. Para volver a esa config hay que
recuperarlos del historial de git, anterior a ese cambio.

- Auto-deploy desde `main`; **preview por PR** (comentario de Vercel con la URL).
- Sólo buildaba si cambió `frontend/` (Ignored Build Step, desde 2026-10-10:
  `vercel.json` + `vercel-ignore-build.sh`, sacados el 2026-11-16). Motivo de
  entonces: los 8 proyectos de la cuenta Hobby compartían los Build CPU
  Minutes. Hoy no hay equivalente en el repo.
- API remota vía `NEXT_PUBLIC_API_URL` (sin `localhost` en config de producto).

## Frontend en Cloudflare Workers (producción desde 2026-10-19)

**Producción: `www.oido.com.ar` y `oido.com.ar` los sirve el Worker
`oido-frontend`** (dominios personalizados, plan Workers Paid), desde el
2026-10-19. Vercel Hobby no permite uso comercial (Pro sale 20 USD/mes y
Workers Paid 5 USD/mes). Vercel queda unos días de respaldo; la sección
"Frontend en Vercel" de arriba describe ese respaldo.

- **`oido.com.ar` → `www`:** Redirect Rule "oido.com.ar a www", 301, conserva
  la ruta y la consulta. Antes lo hacía Vercel.
- **"Always Use HTTPS"** está activado en la zona: `http://` redirige a
  `https://`. Antes también lo hacía Vercel.
- **Volver a Vercel:** sacar los dos dominios personalizados del Worker y
  recrear `oido.com.ar` y `www` como `CNAME
  23e8f3d43999aec1.vercel-dns-017.com` en "DNS only". La regla de
  redirección queda inerte sola.

Etapas y resultados en
[`historial/2026-10-13-cloudflare-prueba-compatibilidad.md`](../historial/2026-10-13-cloudflare-prueba-compatibilidad.md).

- **Adaptador: OpenNext** (`@opennextjs/cloudflare`, fijado en 1.20.13).
  Corre el runtime real de Next 16.4. Se descartó vinext: no compila Oído tal
  como está (se traba con `sharp` en `app/og/oido.jpg/route.ts`) y reimplementa
  Next sobre Vite, con más superficie de diferencias.
- **Comandos** (en `frontend/`): `npm run cf:build` arma el Worker en
  `.open-next/`; `npm run cf:preview` lo sirve local con wrangler en el puerto
  8787; `npm run cf:deploy` publica (necesita la cuenta de Cloudflare). Los E2E
  se corren contra el Worker levantándolo en el 3100 (`npx wrangler dev --port
  3100`) antes de `npm run test:e2e`; Playwright reusa ese servidor.
- **Config:** `frontend/wrangler.jsonc` (Worker `oido-frontend`,
  `nodejs_compat`) y `frontend/open-next.config.ts` (caché de sólo lectura con
  lo prerenderizado; Oído no usa ISR, así que no hace falta R2 ni KV).
- **Trampa 1, parche de OpenNext** (`frontend/scripts/patch-opennext.mjs`, se aplica solo
  en el `postinstall`; no se usa `patch-package` porque trae dependencias con
  avisos "high" de `npm audit`): Next 16.4 lee un manifiesto nuevo,
  `preview-props.json`, que OpenNext 1.20.13 (y antes) no empaqueta (1.20.20 ya lo incluye y el parche quedó de más); sin el parche
  **todas** las páginas dan 500 en el Worker. Es el mismo tipo de bug que
  OpenNext arregló en 1.17.3 para `prefetch-hints.json`. Al subir OpenNext,
  probar sin el parche y borrarlo si ya no hace falta.
- **Trampa 2, imágenes de vista previa:** `/og/oido.jpg` y `/og/oido-x.jpg`
  (hasta el 2026-12-23, `/twitter-image`, que sigue respondiendo con la misma)
  usan `sharp` y leen fuentes del disco, y nada de eso existe en Workers. Se
  arman en el build (como siempre) y `frontend/scripts/cf-static-assets.mjs`
  las copia a los assets estáticos, que Cloudflare sirve sin pasar por el
  Worker. Ese script también escribe el `_headers` de los assets
  (contenido y motivo de cada regla en `frontend/scripts/cf-headers.mjs`):
  desde 2026-10-23, caché de un año e `immutable` para `/_next/static/*` y
  `/maplibre/*` (el worker de MapLibre se pide con `?v=<versión>`), un día
  para `/landing/*` y `/logo-*`; `sw.js`, el manifest y el HTML siguen
  revalidando siempre.
- **Entrada propia del Worker** (`frontend/cloudflare/worker.mjs`, desde
  2026-10-19): envuelve el handler de OpenNext y guarda en la Cache API de
  Cloudflare la página pública `/turno/[id]`: fresca 60 s y, hasta 10 min, se
  sirve al instante mientras se arma la nueva por detrás. Esa página es la que se
  comparte por WhatsApp, y armarla tardaba entre 1,3 y 2 s. La caché usa
  como clave sólo la ruta y deja afuera RSC, lo que no sea 200 y las
  respuestas con `Set-Cookie`; la lógica está en `turno-cache.mjs`, con sus
  tests. Por eso las pantallas «Este turno ya no está disponible» y «No
  encontramos esa página» responden 404 a propósito: no se guardan, y un
  turno que se reabre se vuelve a ver en el momento. Si OpenNext suma Durable Objects nuevos, hay que reexportarlos ahí.
  En `workers.dev` la Cache API no guarda nada, así que ahí no se nota.
  En el panel de la zona, **Caching → Configuration → Browser Cache TTL**
  tiene que quedar en "Respect Existing Headers": si no, Cloudflare reescribe
  el `max-age` de lo que sale de la caché (con 4 h, el celular guardaba la
  página del turno 4 h).
- **Caché de las pantallas en el navegador** (`frontend/cloudflare/paginas-al-dia.mjs`,
  2026-12-21): el HTML y los datos de navegación (RSC) salen con
  `Cache-Control: private, no-cache`. OpenNext los manda con
  `s-maxage=31536000, stale-while-revalidate=2592000`, y con eso el navegador
  mostraba hasta 30 días una pantalla guardada de una versión anterior, que
  tras publicar se rompía con «Algo salió mal». Los archivos de `/_next/static`
  siguen con un año (`scripts/cf-headers.mjs`). Comprobación después de
  publicar: `curl -sI https://www.oido.com.ar/login | grep -i cache-control`.
- **Rutas estáticas:** 33 de 39 se prerenderizan y salen con
  `enableCacheInterception` sin cargar Next. Smart Placement se descartó:
  mueve todo el Worker cerca de Render, y las páginas estáticas, que hoy
  salen desde Buenos Aires, pasarían a salir desde Ohio.
- **`next/image`:** Oído no lo usa (las fotos vienen de Cloudinary ya
  recortadas), así que no hace falta Cloudflare Images.
- **CSP:** desde la etapa 2 (2026-10-14) `vercel.live` sólo entra con
  `VERCEL_ENV=preview`, así que el build de Cloudflare sale sin él. Nonces y
  HSTS del dominio quedan para la etapa 3.
- **Tamaño:** 3,5 MB comprimido. El límite actual de Cloudflare es 64 MiB
  también en el plan gratis (el de 3 MB que se citaba antes ya no corre); el
  primer deploy en el plan gratis anduvo.

### Etapa 4: publicación de prueba en workers.dev (2026-10-19)

- **Dirección:** `https://oido-frontend.julietaarrazate.workers.dev`
  (la cuenta de Cloudflare de Julieta).
- **Cómo se publica:** Workers Builds conectado a GitHub, rama `main`,
  directorio `frontend`, build `npm run cf:build`, deploy `npx wrangler
  deploy`. Cada merge a `main` la vuelve a publicar sola. Las direcciones
  de vista previa están prendidas desde el 2026-12-15 (`preview_urls: true`
  en `wrangler.jsonc`), ver abajo.
- **Variables de build** (todas públicas, de texto): `NEXT_PUBLIC_API_URL`,
  `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`,
  `NEXT_PUBLIC_GOOGLE_CLIENT_ID` y `NEXT_PUBLIC_SENTRY_DSN`. Van en
  *Build variables*, no en las de runtime: Next las incrusta al compilar.
  Opcional: `NEXT_PUBLIC_CF_ANALYTICS_TOKEN` (la etiqueta del sitio en
  Cloudflare Web Analytics), sólo si la inyección automática no llega a las
  páginas; con las dos a la vez las visitas se cuentan doble.
  Opcional: `NEXT_PUBLIC_POSTHOG_KEY` (la clave pública del proyecto de
  PostHog) prende la medición de uso y la grabación de sesiones (ADR-0044);
  sin ella no se carga nada. `NEXT_PUBLIC_POSTHOG_HOST` sólo si no es la
  nube de la UE. `NEXT_PUBLIC_POSTHOG_RECORDING_SAMPLE` (de 0 a 1, por
  defecto 1) es la fracción de sesiones que se graba. Sólo mide en
  `oido.com.ar` y `www.oido.com.ar`: las vistas previas de cada PR llevan la
  misma clave y no mandan nada; `NEXT_PUBLIC_POSTHOG_HOSTS` (lista separada
  por comas) suma dominios y en producción no se carga. Todas son de
  compilación: cambiar una pide volver a publicar.
- **Para que el login ande ahí**, la dirección tiene que estar en (desde el
  2026-12-18 **no** está en `CORS_ORIGINS`: producción es `oido.com.ar` y el
  origen de prueba se sacó; si hay que probar el login ahí, sumarla en
  `render.yaml`, que es el valor que manda, y sacarla después: lo que se cambia
  sólo en el dashboard lo pisa la próxima sincronización):
  - `CORS_ORIGINS` (en `render.yaml`, valor fijo, y en el dashboard);
  - los hostnames del widget de Turnstile;
  - los orígenes autorizados de JavaScript del cliente OAuth de Google.
- **Plan:** la prueba corre en el plan gratis (10 ms de CPU por pedido).
  Mirar *Metrics → Errors* del Worker: si aparece `Exceeded CPU Time Limits`
  (error 1102), pasar a Workers Paid (5 USD/mes) antes del cambio de DNS.

### Vistas previas por PR en Cloudflare (2026-10-23)

Reemplazan a las de Vercel, que dejaron de salir cuando la web pasó a
Cloudflare (el último deploy de Vercel es del 2026-10-19; pedir uno a mano
devuelve `BLOCKED`).

- **Qué son:** las *Previews* de Workers (`npx wrangler preview`, beta
  abierta; pide wrangler 4.135 o más nuevo, el proyecto usa 4.151). Cada
  rama que no es `main` arma su vista previa en
  `<rama>-oido-frontend.julietaarrazate.workers.dev` (la barra de la rama
  pasa a guion) y Workers Builds comenta el link en el PR. La dirección de
  la rama siempre sirve el último commit.
- **Cómo se prende (Julieta, una sola vez):** en el panel de Cloudflare,
  Workers & Pages → `oido-frontend` → *Settings* → *Build*, activar los
  builds de las ramas que no son de producción y confirmar que el comando
  de vista previa sea `npx wrangler preview`. Desde wrangler 4.17x,
  `wrangler.jsonc` necesita el bloque `"previews": {}` (agregado el
  2026-12-12; sin él el armado falla con «needs a `previews` block»).
  Prendidas por Julieta el 2026-12-12.
- **`preview_urls: true` en `wrangler.jsonc` (2026-12-15):** hace falta para
  que la vista previa tenga dirección. Con `false` el armado salía bien pero
  Workers Builds comentaba «No Preview URL was reported» en cada PR (pasó del
  12 al 15 de diciembre). El ajuste es del Worker, no de la rama: se aplica
  cuando se publica producción, así que recién rige después del merge a
  `main`. También prende las direcciones por versión
  (`<versión>-oido-frontend…`), igual de públicas y sin login.
- **Qué anda y qué no:** la landing, los términos y cualquier
  pantalla que no pida datos al servidor. **El login no anda** (la dirección
  no está en `CORS_ORIGINS`, ni en Turnstile, ni en Google OAuth). Para
  sumarlo hace falta aceptar las direcciones de vista previa en esos tres
  lugares; queda para cuando haga falta.
- **Son públicas** (con `X-Robots-Tag: noindex` en `workers.dev`). Si se
  quiere pedir ingreso, Cloudflare Access sobre el Worker.
- **Límites del plan gratis:** 100 vistas previas por Worker y 100 deploys
  por vista previa; al llegar, Cloudflare borra la más vieja. Usan los
  minutos de build de Workers Builds.
- **Trampa:** el *service binding* `WORKER_SELF_REFERENCE` de una vista
  previa apunta al Worker de producción, no a la vista previa. Sólo lo usa
  la cola de revalidación de OpenNext y Oído no revalida (sin ISR), así que
  no cambia lo que se ve.

### Etapa 3: endurecimiento con Cloudflare (runbook)

**Prendida en producción el 2026-10-15**, pasos 0 a 6 (el 7, HSTS de la
zona, queda para más adelante). Qué quedó y cómo se verificó, en
[`historial/2026-10-15-etapa3-prendida.md`](../historial/2026-10-15-etapa3-prendida.md).
Si hay que rehacerlo, este es el orden: cada paso necesita el anterior. Los
valores secretos van sólo en los paneles, nunca acá ni en el chat.

0. **DNS en Cloudflare: hecho el 2026-10-14.** Antes estaba en Vercel
   (`ns1/ns2.vercel-dns.com`; la nota de que "ya usaba Cloudflare" era
   errónea). Se copiaron todos los registros en "DNS only" y, con el "sí" de
   Julieta, se cambiaron los nameservers en NIC Argentina a
   `jocelyn.ns.cloudflare.com` y `terry.ns.cloudflare.com` (zona activa el
   mismo día; web, mail de Google y Resend verificados después). Apex, `www`
   y `*` son CNAME a `23e8f3d43999aec1.vercel-dns-017.com` (la dirección del
   proyecto en Vercel; Cloudflare aplana el del apex), no A con IPs fijas:
   Vercel rota sus IPs. Para volver atrás: nameservers de Vercel en NIC.ar.
1. **API con dominio propio y proxy.** El dominio `api.oido.com.ar` se
   declara en `render.yaml` (`domains:`), no en el dashboard: el servicio es
   *Blueprint managed* y Render no muestra ahí la sección Custom Domains.
   En Cloudflare DNS, `CNAME api
   → staffya-backend.onrender.com` primero en "DNS only" hasta que Render
   diga *Verified* y emita el certificado; recién ahí **con proxy** (nube
   naranja). SSL/TLS en **Full (strict)** (ya está). Probar
   `https://api.oido.com.ar/health`.
2. **Sólo por Cloudflare.** Generar un secreto largo (por ejemplo
   `openssl rand -hex 32`). En Cloudflare, Rules → Transform Rules → Modify
   Request Header, para `http.host eq "api.oido.com.ar"`: *Set static*
   `X-Oido-Edge` = el secreto, y *Set dynamic* `X-Oido-Client-IP` = `ip.src`.
   Recién **después del paso 3** (el frontend publicado ya usando
   `api.oido.com.ar`), en Render, `EDGE_SHARED_SECRET` = el mismo secreto.
   Desde ahí `staffya-backend.onrender.com` responde 403 (salvo `/health`) y
   el límite de intentos cuenta por persona y no por el proxy de Render.
   **Trampas:** si se carga en Render antes que la regla, el backend rechaza
   todo; si se carga antes de que el frontend use la API nueva, el sitio
   (que todavía llama a `onrender.com`) se queda sin login. Para volver
   atrás, vaciar la variable.
3. **El frontend usa la API nueva:** `NEXT_PUBLIC_API_URL=https://api.oido.com.ar/api/v1`
   en el build de Cloudflare (y en el de Vercel, si hubiera que volver), y
   volver a publicar. CORS no cambia: los orígenes permitidos son los del
   frontend. (La trampa del Ignored Build Step de Vercel ya no aplica: el
   script se sacó el 2026-11-16.)
4. **Turnstile.** En Cloudflare, Turnstile → Add widget (modo *Managed*,
   hostnames `oido.com.ar` y `www.oido.com.ar`; sumar el `*.workers.dev` de
   prueba en la etapa 4). Clave del
   sitio → `NEXT_PUBLIC_TURNSTILE_SITE_KEY` en el build del frontend; clave
   secreta → `TURNSTILE_SECRET_KEY` en Render. **Orden:** primero el frontend
   (el widget aparece y manda el token, el backend todavía no lo pide), después
   el backend. Al revés, nadie puede entrar hasta que salga el frontend.
5. **WAF** (Security, plan Free): *Cloudflare Free Managed Ruleset* activo.
   **Bot Fight Mode NO**: en el plan Free se aplica a toda la zona sin
   excepciones y frenaría al servidor del frontend cuando arma `/turno/[id]`
   (pide los datos a la API desde un datacenter) y a los monitores de
   `/health`. Contra robots alcanzan Turnstile y el límite de intentos.
6. **Límite de intentos en el borde** (Security rules → Rate limiting; el plan
   Free da **una** regla, por IP, período de 10 s y bloqueo de 10 s, y en la
   expresión **sólo acepta la ruta**, no host ni método):
   `(http.request.uri.path in {"/api/v1/auth/login" "/api/v1/auth/register"
   "/api/v1/auth/forgot-password" "/api/v1/auth/reset-password"
   "/api/v1/auth/guest"})`, 5 pedidos cada 10 s → Block (la regla se llama
   «Login y registro»; `reset-password` se sumó el 2026-12-17). Esas rutas
   sólo existen en la API, así que alcanza. El backend sigue con sus propios
   límites por minuto, que ahora sí ven la IP real. Para probarla hay que
   hacerlo desde una sola IP (el navegador de casa): un cliente que sale por
   varias IPs no la dispara.
7. **HSTS del dominio** (SSL/TLS → Edge Certificates): HSTS con
   `max-age` de 6 meses e *Include subdomains*. *Preload* recién cuando todo
   lo anterior lleve semanas andando: es difícil de deshacer.

Qué protege y qué no, en
[`historial/2026-10-14-cloudflare-endurecimiento.md`](../historial/2026-10-14-cloudflare-endurecimiento.md).

## Entornos

- **development:** `DEBUG=true`, DB local, CORS a `localhost:3000` (default de
  `config.py`). No es config de producto.
- **production:** Render + Vercel con las env vars de arriba.

## DB en Neon: backups y restore (R0.1/R0.2)

La DB productiva vive en **Neon** (la free de Render expiraba a los 90 días;
`DATABASE_URL` en Render apunta a Neon — el connection string con
`sslmode`/`channel_binding` se normaliza solo en `config.py`, PR #56).

- **Backups:** Neon guarda historial continuo (point-in-time restore) según el
  plan; en el free tier el retention es limitado (~24 h–7 días). Para respaldo
  frío adicional: `pg_dump "$DATABASE_URL" > staffya-$(date +%F).sql` (usar el
  connection string **sin** `+asyncpg`, el de la consola de Neon) — conviene
  correrlo antes de cualquier migración riesgosa.
- **Restore point-in-time:** consola de Neon → Branches → *Restore* al
  timestamp deseado (crea una branch con el estado pasado; se puede promover o
  copiar datos). Restore desde dump: `psql "$CONNECTION_STRING" < backup.sql`.
- **Verificación post-cambio de DB:** el deploy migra al arrancar; si la
  migración falla, Render conserva el deploy anterior. Chequear `GET /health` y
  los logs del servicio.

## Diagnóstico: "no pudimos interpretar el texto" (Gemini)

Los dos mensajes que puede mostrar la app significan cosas distintas —
conviene leerlos con cuidado antes de tocar nada:

| Lo que ve el comercio | Qué pasó | Dónde se arregla |
|---|---|---|
| *"La interpretación por IA no está configurada en este servidor"* (503) | Falta `GEMINI_API_KEY` | Render → Environment |
| *"No pudimos interpretar el texto. Completá los datos a mano."* (502) | La clave está, pero la llamada a Google **falló** | Ver logs (abajo) |

Para el segundo caso, la causa real está en los logs de Render:
`_call_gemini` (en `app/core/gemini.py`) loguea **el modelo con el que
llamó** y el cuerpo del error que devuelve Google, que dice si es cuota
agotada (free: 500 requests/día el principal, 20 cada reserva), clave inválida o **modelo dado de baja**.
La línea se ve así:

```
ERROR ... Gemini (gemini-3.5-flash-lite) respondió 404: {"error":{...}}
```

### Migrar de modelo (`GEMINI_MODEL`)

El caso "modelo dado de baja" ya pasó una vez y rompió la feature en
producción (`gemini-2.5-flash`, ver `docs/STATUS.md` 2026-08-11). El modelo
se fija a mano —nunca el alias `-latest`— para que un cambio de Google no
entre sin que nadie lo decida; pero **desde 2026-08-17 es una env var, no
una constante de código**: antes estaba adentro de la URL, así que la única
salida era un deploy con cambio de código aunque el operador ya supiera qué
modelo poner.

1. Listar los modelos vigentes para la clave:
   `curl "https://generativelanguage.googleapis.com/v1beta/models?key=$GEMINI_API_KEY"`
   — mirar que el elegido tenga `generateContent` en `supportedGenerationMethods`.
2. Render → Environment → `GEMINI_MODEL` = el nombre exacto (ej.
   `gemini-3.5-flash-lite`). Guardar dispara el redeploy.
3. Verificar en `/publicar` con un texto de prueba; si sigue fallando, el
   log ahora dice con qué modelo se llamó, así que se distingue "puse mal el
   nombre" de "la cuota está agotada".

El default del código (`gemini_model` en `app/core/config.py`) sigue siendo
la referencia cuando la variable está vacía; conviene actualizarlo en el
repo después de un cambio de modelo así el próximo entorno arranca bien.

## Runbook: interruptor `LOCALES_VALIDADOS_OBLIGATORIO` (locales validados, ADR-0063)

Apagado por defecto en el código y **apagado en producción**. Apagado, el servidor
guarda el local del turno si viene, pero no rechaza nada.

**Antes de prenderlo** (`LOCALES_VALIDADOS_OBLIGATORIO=true` en Render, servicio
`staffya-backend`; con el «sí» de quien autoriza):

1. Vaciar la cola «Para validar» de administración: la migración 0093 dejó **en
   revisión** el local principal de cada comercio que ya tenía dirección. Con la
   regla prendida, un comercio sin local validado no publica.
2. Que la pantalla que manda el local esté desplegada. Una app de antes sigue
   andando si publica en la dirección de un local validado (se reconoce por la
   dirección o por el punto, a 100 m); «en otra zona» en un turno normal deja de
   andar, a propósito.

**Apagarlo** (`false`, o borrar la variable) vuelve todo a como estaba: Render
despliega solo y en un par de minutos se puede publicar en cualquier dirección
otra vez. No hay nada que limpiar en la base.

## Runbook: interruptor `URGENTE_DIRECTO` (carril urgente, ADR-0034)

Apagado por defecto en el código. **En producción está prendido desde el
2026-12-28** (Abril): `URGENTE_DIRECTO=true` en Render, servicio
`staffya-backend`. Para apagarlo, poner `URGENTE_DIRECTO=false` ahí mismo;
Render vuelve a desplegar solo y en un par de minutos «Postularme» vuelve a
ser el de siempre. El
reconocimiento «Puedo ir ya» se guarda en cada postulación
(`shift_applications.se_ofrecio_para_ya`) y vale mientras el turno no empiece.

- **Apagar y volver a prender en menos de un día:** antes de prenderlo de
  nuevo, limpiar las marcas con
  `UPDATE shift_applications SET se_ofrecio_para_ya = false;`. Con la regla
  apagada no se guardan marcas nuevas, pero las que quedaron de antes siguen
  en la base y, al prenderla, el comercio vería «Puede ir ya» y aceptarlas
  confirmaría el turno de gente que ya cambió de idea sin que nadie se lo
  preguntara de nuevo.
- **Pasado un día ya no hace falta:** el carril sólo alcanza a turnos que
  empiezan en menos de 6 horas al postularse, así que los turnos de esas
  postulaciones ya empezaron (y se cerraron o vencieron).
- Nada de esto toca los Términos: la frase ya está publicada
  (`LEGAL_TERMS_VERSION` `2026-11-28-1`).

## Runbook: prender el email transaccional (Resend)

**Síntoma si está apagado:** "Recuperar contraseña" responde *"si el mail
existe, te enviamos un enlace"* y **no llega nada** (reporte real de Julieta,
2026-08-17). Lo mismo con verificación de email y cualquier aviso. No es un
bug del flujo: sin `RESEND_API_KEY` el backend inyecta `NullEmailSender`, que
sólo escribe una línea en el log y nunca falla — decisión deliberada para que
un problema de email jamás rompa un registro o una asignación de turno. El
costo es que el fallo es silencioso; por eso el arranque ahora deja un
`WARNING` explícito en los logs de Render cuando la clave falta.

Pasos:

1. Crear cuenta en [resend.com](https://resend.com) (plan free: 3.000
   emails/mes, 100/día — de sobra para la beta).
2. **Verificar un dominio propio.** Sin esto, Resend sólo entrega a la casilla
   dueña de la cuenta: el default `onboarding@resend.dev` sirve para probarte
   a vos misma, pero **no** para escribirle a un usuario real. Requiere poder
   agregar registros DNS (ver la sección de dominio propio más abajo).
3. Crear una API key (`Full access` alcanza) y cargarla en Render →
   Environment → `RESEND_API_KEY`.
4. Cargar `EMAIL_FROM` con el remitente del dominio verificado, formato
   `Oído <hola@tudominio.com>`.
5. Redeploy. Verificar en los logs que **no** aparece el `WARNING` de
   `RESEND_API_KEY sin configurar`, y probar el flujo real de recuperación.

> Mientras el paso 2 no esté hecho, se puede cargar igual la API key para
> probar: los emails van a llegar sólo a la casilla con la que se registró la
> cuenta de Resend. Es suficiente para validar el flujo de punta a punta.

## Runbook de lanzamiento: apagar el modo demo (R1.6)

`SEED_DEMO_DATA=true` siembra ~26 cuentas demo **con contraseña pública
conocida** — correcto para la etapa de demostración, inaceptable con usuarios
reales. Antes de abrir la beta:

> **Hecho el 2026-10-22:** flag en `false` y las 26 cuentas demo purgadas de Neon (respaldo previo en una rama de Neon). **Desde el 2026-11-19 la siembra no corre en producción aunque el flag quede prendido** (`scripts/startup_seed.py` avisa y sigue). Lo que sigue es cómo funcionaba mientras estuvo prendido.
>
> **Mientras estuvo prendido (2026-09-22 a 2026-10-22):** Julieta lo prendió para ver la app
> poblada sin usuarios reales. Cada arranque del backend **repone** los turnos
> de los comercios demo que se quedaron sin turnos vigentes (antes se
> sembraban una sola vez y al día siguiente la app volvía a verse vacía), con
> pagos de 2026 y a la hora típica de cada puesto. Dos efectos a tener en
> cuenta: los turnos demo **entran en la referencia de pago** (ADR-0012,
> mediana de los últimos 60 días), así que purgarlos (paso 2) también limpia
> esa referencia; y las cuentas demo tienen contraseña pública — no mezclar
> con usuarios reales.

1. **Apagar el seed:** `SEED_DEMO_DATA: "false"` en `render.yaml` **y** en
   Render → Environment → `SEED_DEMO_DATA=false` (o borrar la variable) — los
   dos, para que no se contradigan: un valor declarado en el blueprint puede
   volver a pisar el del panel en una sincronización. Redeploy automático; el arranque salta el seed (es
   idempotente pero ya no debe correr).
2. **Purgar las cuentas demo:** todas usan emails `demo.*@staffya.com` /
   `*.demo@staffya.com` (ver `scripts/seed_demo_data.py`). Borrarlas en cascada
   (turnos, postulaciones, chats, reseñas y sesiones cuelgan de ellas) desde un
   `psql` contra Neon, **después de un `pg_dump` de respaldo**. Verificar con
   `SELECT count(*) FROM users WHERE email LIKE '%@staffya.com'` → 0.
3. **Rotar secretos si hace falta:** si las credenciales demo aparecieron en
   material público (pitchs, videos), no basta con borrar las cuentas — revisar
   que no exista otra cuenta con esa misma contraseña.
4. **Smoke test:** login con una cuenta real, publicar un turno, postularse,
   chat. `GET /health` OK y sin errores en Sentry.

## Dominio propio: `staffya.com.ar` (futuro, no arrancado)

Cloudflare **no se usa hoy** (no hay nada que configurar en el código para
él); es para el día que se conecte el dominio propio en vez de
`staffing-gastro.vercel.app`. El código **ya asume ese dominio** en varios
lugares (`app/layout.tsx` `metadataBase`, `app/sitemap.ts`, `app/robots.ts`,
todos con `https://staffya.com.ar` hardcodeado) — no hace falta tocar nada
ahí, sólo conectar el dominio de verdad.

Rol de cada pieza: **Vercel** sirve el sitio y emite el certificado HTTPS;
**Cloudflare** sólo resuelve el DNS (decide a qué IP/host apunta el dominio).
No son alternativas entre sí — Cloudflare no aloja el frontend, Vercel sí.

Pasos, en orden:

1. **Vercel primero**: Project → Settings → Domains → agregar
   `staffya.com.ar` (y `www.staffya.com.ar` si se va a usar). Vercel muestra
   los registros DNS exactos a crear (típicamente un `A` a su IP para el
   apex y un `CNAME` a `cname.vercel-dns.com` para `www`).
2. **Cloudflare**: agregar el dominio (si el registrador no es Cloudflare,
   cambiar los nameservers del dominio a los que da Cloudflare) y cargar ahí
   los registros que pidió Vercel.
   - **Importante**: dejar esos registros en **"DNS only"** (nube gris, no
     naranja) al conectar. El proxy de Cloudflare (nube naranja) es lo que
     da CDN/WAF gratis, pero puede chocar con el certificado SSL que emite
     Vercel al validar el dominio la primera vez. Una vez que Vercel
     confirma el dominio como válido (tilde verde en su panel), se puede
     probar a activar el proxy; si algo se rompe, volver a "DNS only".
3. **Backend (Render) — `CORS_ORIGINS`**: hoy sólo tiene
   `https://staffing-gastro.vercel.app` (`render.yaml`). Es una lista
   separada por comas (`cors_origins_list` en `app/core/config.py`): agregar
   `https://staffya.com.ar` (y `https://www.staffya.com.ar` si aplica) **sin
   sacar** la URL de Vercel — conviene dejarla como fallback.
4. **Google OAuth**: si el login con Google ya está activo, sumar
   `https://staffya.com.ar` a los "Authorized JavaScript origins" del
   Client ID en Google Cloud Console (Credentials) — si no, el botón tira
   error de origen no autorizado desde el dominio nuevo.
5. **CSP del frontend**: **no hay que tocar nada**. La política en
   `next.config.ts` usa `'self'` para script/style/imagen propia (resuelve
   solo al origen que sirve la página) y sólo lista orígenes *externos*
   (backend, mapas, Google, Sentry) — ninguno depende del dominio del
   frontend.
6. **Verificación**: `https://staffya.com.ar/health`-equivalente no existe en
   el frontend, pero sirve entrar a `/login` y confirmar que el candado
   HTTPS es válido (lo emite Vercel, no Cloudflare) y que el login con
   Google (si está activo) sigue funcionando desde el dominio nuevo.

## Riesgos / pendientes

> - **Seed en producción:** sigue activo a propósito durante la demo; ver
>   runbook de lanzamiento arriba para apagarlo.
> - **Migraciones al arrancar:** una migración fallida bloquea el deploy
>   (deseable como fail-fast) y queda andando la versión anterior. Si la
>   migración salió bien y lo que falla es la app, se vuelve con «Rollback» de
>   Render ([INCIDENTES.md](./INCIDENTES.md) §3). El restore de Neon (arriba) es
>   sólo para datos dañados.
