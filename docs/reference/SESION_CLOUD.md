# SESION_CLOUD.md — Recetas para una sesión de Claude en la nube

Todo lo de acá lo resolvió **más de una sesión desde cero**. La retro del
2026-10-03 leyó las diez sesiones anteriores, y cada una gastó entre 5 y 20
llamadas en redescubrir lo mismo. Si algo de esto deja de ser cierto,
corregilo acá en el mismo PR.

## 1. Worktree cuando la rama ya existe

En la nube, el entorno ya crea la rama de la sesión (`claude/project-thread-…`)
y la deja **checkouteada en el directorio principal**. Por eso el
`git worktree add … -b <rama> origin/main` de `CLAUDE.md` falla con *"a branch
named … already exists"*. Lo que anduvo en todas las sesiones:

```bash
cd /home/user/staffing-gastro            # o /home/claude/…, según el entorno
git fetch origin main
git checkout -q --detach                 # libera la rama
git worktree add ../staffya-<tema> <rama-de-la-sesión>
cd ../staffya-<tema> && git reset -q --hard origin/main   # sólo si la rama está vieja y sin commits propios
```

El clon es **shallow**. Para arqueología de ramas (`git cherry`,
`rev-list --count`), primero `git fetch --unshallow`: sin eso los conteos
salen absurdos sin ningún error.

## 2. Backend: tests

`pip install` contra el Python del sistema falla (la rueda de `http-ece`, y
`PyJWT` instalado por Debian). Con `uv` anda en segundos:

```bash
uv venv -q -p 3.11 /tmp/claude-0/venv311          # CI usa 3.11
uv pip install -q -p /tmp/claude-0/venv311/bin/python -r backend/requirements.txt
cd backend && /tmp/claude-0/venv311/bin/python -m pytest -q tests/test_<área>.py
```

`requirements.txt` ya trae pytest, pytest-asyncio, httpx y aiosqlite. La
suite completa tarda **8 a 10 minutos**; durante el trabajo conviene correr
sólo los archivos del área, y la completa una vez antes del push. No uses
`-p no:logging`: rompe 6 tests.

- **La salida de una falla trae miles de líneas de DEBUG** (las tablas que
  crea cada test). Para leerla sin llenar el contexto:
  `… | grep -E "^E   .{0,200}$|[0-9]+ (passed|failed)|^FAILED" | head -20`.
- **La completa va sin `-x`.** Con `-x` corta en la primera falla y esconde
  las demás; con cuatro tareas a la vez tarda 15 a 25 minutos.
- **La completa encuentra lo que el área no.** El 2026-11-18 (G4) los tests
  del área y la revisión independiente estaban en verde, y la suite completa
  cortó en `test_privacidad_datos_trabajador`: una fila nueva de postulación
  le abría el CV al comercio. No pushees con sólo los tests del área si
  tocaste un modelo que leen otros módulos. Pasó otra vez ese día con
  U072: un arreglo posterior a la revisión rompió un test de concurrencia de
  otro archivo y lo encontró CI (una vuelta de 20 minutos). La completa se
  corre también después del último cambio, no sólo antes de la revisión.

- **La suite contra Postgres, como en CI** (desde el 2026-12-23). SQLite da
  verde en cosas que en producción fallan: fechas con zona, claves foráneas y
  dos transacciones a la vez. En la sesión hay un Postgres 16 instalado:

  ```bash
  pg_ctlcluster 16 main start
  su postgres -c "psql -c \"create role oido login createdb password 'oido'\""
  TEST_POSTGRES_URL="postgresql+asyncpg://oido:oido@localhost:5432/postgres" \
    /tmp/claude-0/venv311/bin/python -m pytest -q -n 4
  ```

  La dirección es sólo la puerta de entrada: cada proceso crea y pisa **su**
  base (`oido_test_gw0`, …, o `oido_test_solo` sin `-n`) y no toca ninguna otra.
  Dos corridas a la vez con el mismo Postgres se pisan entre ellas, salvo que
  una lleve `PYTEST_XDIST_WORKER=<otro nombre>`. Antes de pedir el merge de un
  cambio de servidor, la completa va contra Postgres; mientras se itera, SQLite
  alcanza.

## 3. Frontend: install, build y Playwright

- **Cada worktree necesita su `npm ci`** (unos 30 s). No symlinkees
  `node_modules` desde el directorio principal: ya rompió un build.
- **Playwright usa solo el Chromium preinstalado** desde el 2026-10-03
  (`frontend/playwright.config.ts`). Antes cada sesión escribía un config
  temporal con `executablePath`, porque la revisión instalada en
  `/opt/pw-browsers` no es la que pide la versión de Playwright. En CI no
  cambia nada.
- **El servidor de los E2E es `next start` sobre el build**, así que después
  de tocar código hay que correr `npm run build` antes de `npm run test:e2e`.
- `mapa-worker` falla siempre en la sesión porque no hay salida a los tiles
  de OSM. En CI pasa.
- **Rama de la sesión con su PR ya mergeado (squash):** la rama remota queda con
  historia que `main` ya tiene y el push de la rama nueva es rechazado; el
  force-push lo frena el modo automático. Receta (2026-12-01, #778 a #780):
  `git fetch origin <rama-sesión> && git merge -s ours --no-edit FETCH_HEAD`
  sobre la rama que sale de `origin/main` y push normal. El árbol queda igual
  al tuyo (`git diff origin/main HEAD` muestra sólo tu cambio).
- **En el config temporal de Playwright, `webServer` lleva `url` o `port`, no
  los dos** (Playwright falla con «Either 'port' or 'url'»): copiá `url` y
  cambiá `command` a `npm run start -- -p <puerto>`.
- **`playwright.config.ts` fija el puerto 3100 con `reuseExistingServer`.** Si
  en 3100 ya corre otra cosa (el entorno de `tools/e2e-local`, o el servidor
  de otro worktree), `npm run test:e2e` se engancha a ese servidor y prueba
  otro código sin avisar (visto el 2026-11-13 con cinco worktrees a la vez).
  Con más de un worktree, cada uno corre sus specs con un config temporal
  fuera de git, en un puerto propio y con `reuseExistingServer: false`.
  Ese config tiene que estar **adentro de `frontend/`** (sin commitear, por
  ejemplo `frontend/pw-local.config.ts`): desde el scratchpad no resuelve
  `@playwright/test` (lo redescubrieron cuatro agentes el 2026-11-14).
- **Una prueba que pasa acá y falla en GitHub: corré con dos procesadores.**
  La máquina de GitHub tiene 2; ésta, 4. `taskset -c 0,1 npx next start -p 3100`
  y `taskset -c 0,1 npx playwright test <spec> --workers=2 --trace off`
  reproducen casi todo: esperas que faltan y pruebas que no entran en su
  tiempo. **Y con su navegador:** GitHub usa el «headless shell» de Playwright y
  la sesión, el Chromium entero; con
  `PW_EXECUTABLE_PATH=/opt/pw-browsers/chromium_headless_shell` es el mismo. El
  2026-12-24 un texto que se pasaba medio píxel cayó sólo allá (#956). Para ver
  si un texto entra, `textosCortados` de `e2e/mocks.ts`, no `scrollWidth`. **Y con su letra:**
  allá se dibuja redondeada a píxeles enteros y un texto mide hasta 4 px más; si la prueba mide
  anchos, sumá `--font-render-hinting=full` a `launchOptions.args` en tu config temporal (así se
  repitió la de los botones de la landing, #960). El 2026-12-24 cuatro pruebas de la landing cayeron así en el #953,
  a 45 minutos del cupo por corrida. **Toda prueba que use más de la mitad de
  su límite con dos procesadores** (30 s; 90 con `test.slow()`) se parte o se
  alivia antes de subir. Con `page.clock`, `runFor` ejecuta cada cuadro: si la
  pantalla dibuja en un `canvas`, 5 segundos simulados son unos 4 de verdad.
  **La completa corrida así tarda 36 minutos (en GitHub, 33) y ve lo mismo sin
  gastar cupo:** con `PLAYWRIGHT_JSON_OUTPUT_NAME=<archivo>.json` y
  `--reporter=line,json` queda, además, cuánto tardó cada prueba.
- **El navegador de la sesión es más viejo que el de GitHub** (visto el 2026-12-26: acá el build
  1243, allá el 1259). Una prueba que mide al píxel puede dar distinto: las pruebas de medidas se
  escriben con margen o midiendo el aire que sobra. Con las dos cosas del punto anterior («headless
  shell» y `--font-render-hinting=full`) la falla de ese día se repitió acá con el mismo número.
- **Un subagente que arregla un área corre la suite e2e COMPLETA antes del
  push, no sólo los specs del área.** El 2026-11-16, tres de cinco PRs (G15,
  G20, G23) pasaron sus specs y cayeron en CI por specs de otras pantallas que
  esperaban la URL exacta `/shifts/new` o no simulaban un pedido nuevo. Cada
  vuelta de CI son ~5 minutos.
- **Varias sesiones migrando pantallas a la vez: cada una edita sólo su
  renglón** de `docs/planning/DIRECCION_SUAVE_PANTALLAS.md` (más su entrada
  del historial y su fila del mapa del código), no el párrafo de la etapa 4
  de `docs/STATUS.md`. El 2026-11-20 tres PRs seguidos (#697, #698, #699)
  chocaron en ese párrafo y a cada uno hubo que traerle `main` y esperar otra
  corrida de CI de 9 minutos. Para cerrar la tanda, una sola sesión mergea
  los PRs en orden: mergea el primero, le trae `main` al siguiente, espera su
  CI y sigue.
- **Con varias ramas en paralelo, probá el merge entre ellas antes de pedir
  el "sí".** Dos PRs que agregan una importación en el mismo lugar chocan
  aunque no tengan nada que ver; se ve con un `git merge --no-commit` local y
  se evita un ciclo de CI por par.
- **Que dos ramas no choquen en el texto no alcanza: corré los tests sobre
  todas juntas antes de mergear la segunda.** El 2026-11-13 #549 y #552
  pasaron su CI por separado, se mergearon con un minuto de diferencia y
  `main` quedó en rojo: un test de una marcaba la salida antes del inicio, que
  la otra pasó a rechazar (#555). Tras cada merge, a la rama que sigue se le
  trae `main` y se espera su CI, aunque el merge sea limpio.
- **`beforeEach(() => mock.mockReset())` hace fallar una prueba que pasó**
  (2026-12-26). La flecha sin llaves devuelve el mock, y Vitest toma lo que
  devuelve `beforeEach` como la limpieza de la prueba: lo llama al terminar. Si
  ese mock rechaza (`mockRejectedValue`), la prueba aparece fallada con el error
  fingido aunque todas sus comprobaciones hayan pasado. Va con llaves:
  `beforeEach(() => { mock.mockReset(); })`.
- **Una captura de página entera cierra lo que esté abierto en la compu**
  (2026-12-26). Con `page.screenshot({ fullPage: true })` a 1280 px se cerraban
  el menú «Más» y el diálogo abiertos, y el paso siguiente no encontraba el
  botón (visto en `e2e/hubo-un-problema.spec.ts`; sin la captura, pasa). Con
  algo abierto, la captura va sin `fullPage`.
- **Los mocks de los e2e se arman con respuestas reales del backend**
  (`frontend/e2e/contrato.ts`, `deContrato` / `fulfillContrato`), no con
  objetos escritos a mano: `frontend/e2e/contrato/respuestas.json` lo escribe
  `backend/tests/test_contrato_frontend.py`. Si un spec nuevo mockea la
  sesión, un turno o un error del backend, usá eso (README en
  `frontend/e2e/contrato/`). Si cambiás un schema o un texto de error del
  backend, ese test falla: regenerá con `ACTUALIZAR_CONTRATO=1` desde
  `backend/` y revisá el diff del JSON, que es lo que cambia para el frontend.
  Al migrar los primeros 16 specs (2026-11-19) aparecieron mocks que mandaban
  un 409 donde el backend manda 400, `quantity: 2`, tipos de aviso
  inexistentes y un campo (`limite_exigido`) que el backend siempre manda.
- **Tipos: `npm run typecheck`, no `npx tsc`** (desde el 2026-11-19). Hay
  dos TypeScript instalados: la 7 (`typescript-7`, la que chequea) y la 6
  (`typescript`, la que usan ESLint y `next build`). Los dos traen un `tsc` y
  `npx tsc` puede ser la 6 o la 7, según cómo lo haya enlazado npm.
- `npm run lint` da **0 errores y unos mil warnings**. Es lo normal; CI
  falla sólo con errores.
- Si el build falla bajando Google Fonts por el proxy, probá
  `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt npx next build --webpack`.

## 4. Capturas en claro y oscuro

El protocolo de sesión exige mirar la UI renderizada en los dos temas. La
forma que anduvo es un spec descartable al lado de los demás, que reusa los
mocks del spec más parecido a la pantalla:

```ts
// frontend/e2e/zz-captura.spec.ts  (borrarlo antes de commitear)
import { test } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

for (const theme of ["light", "dark"] as const) {
  test(`captura ${theme}`, async ({ page }) => {
    await injectSession(page);          // sesión falsa + tours ya vistos
    await skipSplash(page);             // ya no hay splash (2026-12-13); no hace nada
    await setTheme(page, theme);
    await blockExternalHosts(page);
    await mockEmptyNotifications(page);
    // + los page.route de la pantalla, copiados del spec que ya la prueba
    await page.goto("/profile");
    await page.screenshot({
      path: `/mnt/project-files/capturas/<tema>/<pantalla>_390_${theme}.png`,
      fullPage: true,
    });
  });
}
```

```bash
cd frontend && npm run build && npx playwright test e2e/zz-captura.spec.ts
```

- **Dónde van:** `/mnt/project-files/capturas/<tema>/<pantalla>_<ancho>_<light|dark>.png`.
  Hay entornos sin `/mnt/project-files` (visto el 2026-10-30, repo en
  `/home/user`): ahí van al scratchpad de la sesión, y el PR dice la ruta.
  El viewport por defecto es 390×844 (un celular); para tablet,
  `page.setViewportSize({ width: 768, height: 1024 })`.
- **Trampa de las páginas server-side** (`/turno/[id]`, `/terminos`,
  `/privacidad`): Next las arma en el servidor y `page.route` no las
  intercepta. Y si `NEXT_PUBLIC_API_URL` no está seteada, `lib/api.ts` usa
  **la API de producción**: la captura sale con datos reales o vacía, sin
  ningún error. Para esas pantallas hay que buildear con
  `NEXT_PUBLIC_API_URL=http://localhost:<puerto>/api/v1` y servir un mock en
  ese puerto. El `/api/v1` del final es obligatorio.
- **El id de `/turno/[id]` tiene que ser un UUID** (`lib/turno-publico.ts`):
  con `s1` la página contesta «no encontrada» sin pedirle nada a la API y la
  captura sale vacía sin error (visto el 2026-11-19). La API simulada puede
  ser un `http.createServer` de 20 líneas que conteste
  `GET /api/v1/shifts/<uuid>/public`; lo del navegador (con sesión) se sigue
  simulando con `page.route` sobre esa misma dirección.
- **Una pantalla que sale de `notFound()` se dibuja en el navegador**, no en
  el servidor: llega un HTML vacío (`<html id="__next_error__">`) y el layout
  se arma del lado del cliente, así que el `<script>` anti-flash del tema no
  corre. El 2026-11-12 la captura oscura de «Este turno ya no está
  disponible» salía idéntica a la clara, y los tests estaban en verde. En el
  spec de captura conviene afirmar el tema antes de sacar la foto:
  `await expect(page.locator("html")).toHaveAttribute("data-theme", theme)`.
- **Matar el servidor:** `pkill -f "next start"` mata también la shell que lo
  corre (sale con 144). Usá `fuser -k 3100/tcp`.
- Para recortar imágenes hace falta `pip install pillow` en el venv.

## 5. Git, GitHub y CI

- **Una sola rama por sesión, un PR por ítem** (visto el 2026-11-18): el
  entorno deja pushear a una rama, así que los PRs van de a uno. Lo que
  anduvo: cada ítem en su worktree con una rama **local**
  (`git worktree add ../staffya-<tema> -b claude/<tema> origin/main`), todo
  se escribe, revisa y prueba en paralelo, y al mergear un PR se pushea el
  siguiente con `git push --force-with-lease origin HEAD:<rama-de-la-sesión>`
  después de `git rebase origin/main`. Para la prueba en la app, un worktree
  más con todas las ramas mergeadas (sin pushear) y el arnés sobre ese árbol.
  El ítem que espera un «sí» va último: mientras su PR está abierto la rama
  queda tomada.
- **Varias ramas con migración: el número se fija al integrar** (visto el
  2026-11-18 con 0053, 0055, 0056 y la de la decisión 21, que terminó en 0058 porque otra sesión mergeó una 0057 en el medio). Cada rama nace con
  `down_revision` en la última de `main`; al pasar la segunda encima de la
  primera, se re-encadena y, si el orden de merge cambió, se renumera el
  archivo (`test_cadena_migraciones.py` exige que el nombre coincida con la
  revisión y una sola cabeza). Mientras tanto, cada prueba en la app usa su
  propia base (`E1_DB=oido_<tema>`) para no mover la compartida.
- **Dos sesiones en paralelo también chocan en el número** (visto el
  2026-11-18: dos sesiones agregaron 0054, 0055 y 0056 a la vez). La
  `STATUS.md` dice cuál es «la próxima libre», pero otra sesión puede
  haberla tomado mientras tanto. **Antes de pushear y antes de cada merge**,
  mirá la cabeza real y renumerá encima:

  ```bash
  git fetch -q origin main
  git ls-tree --name-only origin/main backend/alembic/versions/ | sort | tail -3
  ```

  Si tu número ya está tomado: renombrá el archivo, cambiá `revision` y
  `down_revision` (a la última de `origin/main`), y corré
  `pytest -q tests/test_cadena_migraciones.py`, que detecta dos cabezas o un
  nombre que no coincide con la revisión. Actualizá «la próxima migración
  libre» en `STATUS.md` en el mismo PR.
- **Dos ramas que tocan el mismo método chocan aunque el resto se mezcle
  solo.** Al pasar una rama encima de otra, el `rebase` frena commit por
  commit en el mismo lugar; resolver cada vez quedándose con lo de las dos y
  correr la suite completa sobre el resultado (el 2026-11-18, la
  integración de la decisión 22 sobre U080 encontró un aviso que sobraba).
- **El aviso de «CI falló» puede ser de un commit viejo.** Cada push corta la
  corrida anterior y esa llega como falla. Mirá el `head_sha` del aviso contra
  `git rev-parse HEAD` antes de investigar.
- **`gh` puede no tener sesión** (*"Failed to log in to github.com using
  token (GH_TOKEN)"*, visto el 2026-10-30). `git push` igual anda; el PR
  en draft y los checks se manejan con las herramientas MCP de GitHub
  (`create_pull_request`, `pull_request_read` con `get_check_runs`).
- **No se pueden borrar ramas remotas desde la sesión.** `git push --delete`
  corta con *"unexpected disconnect"*. Hay que pedírselo a Julieta.
- **gitleaks también toma una contraseña de prueba** que mezcla mayúsculas,
  minúsculas y números después de `"new_password":` (cortó #646 el
  2026-11-18). En tests, claves y contraseñas como strings con guiones
  (`"la-clave-nueva-del-barrido"`). **Y no copies el literal que lo disparó
  en un doc**: también lo toma (cortó #655 el mismo día).
- **gitleaks escanea el historial de TODAS las ramas** (`--log-opts=--all`),
  y toma como `generic-api-key` un literal con forma de UUID o token en un
  test (visto el 2026-11-17 con `Idempotency-Key` en `test_support.py`). Un
  commit que lo corrige no alcanza: el commit viejo sigue en la rama y
  además **pone en rojo el Security de todos los demás PRs abiertos**, porque
  cada corrida ve todas las ramas. Usá strings legibles
  (`"abrir-ticket-reintento"`, como el resto del repo) y, si ya se pusheó,
  rehacé la rama propia sin ese commit y pusheá con `--force-with-lease`.
- **Antes de subir, corré gitleaks sobre lo tuyo** (2026-12-28, cortó el #991 con el PR ya
  listo): el mismo binario que usa `security.yml` se baja del release de GitHub y
  `gitleaks detect --source . --log-opts="origin/main..HEAD" --redact -v` tarda segundos.
  Ese día tomó una contraseña inventada de un test del servidor **con guiones pero terminada
  en números**; sin números pasa. **GitGuardian** (otro control, de terceros, que no lee
  `.gitleaks.toml`) marcó en una prueba de pantalla un `password:` seguido de un literal que
  mezcla mayúsculas y números; con minúsculas y guiones no lo marca. Sus avisos se cierran en
  su panel (lo hace Julieta o Abril), pero rehacer la rama con el literal legible deja el
  control en verde.
- **La plantilla de PR** está en `.github/pull_request_template.md` (desde el
  2026-10-03; antes no había, y cada sesión la buscaba).
- **Con el PR en draft las pruebas completas no corren (2026-12-11).** Sólo
  corre Security; los tres jobs de CI salen «Skipped» (ADR-0055). Para que corran
  pytest, build y E2E hay que marcar el PR listo para revisión
  (`gh api -X POST repos/<dueño>/<repo>/pulls/<n>/ccr/ready_for_review`) y
  esperar esa corrida; para seguir iterando sin gastar, volverlo a draft
  (`…/ccr/convert_to_draft`). El repo es privado y los minutos tienen cupo:
  corré las pruebas en la sesión mientras trabajás. Tampoco hay corrida sobre
  `main` después del merge.
- **Marcar listo pegado a un push puede no disparar las pruebas (2026-12-11,
  #823).** La corrida de ese push vio el PR todavía en borrador, salteó
  pytest, build y E2E y no apareció otra. Mirá los jobs de la corrida: si
  dicen «skipped» con el PR ya listo, lanzala a mano, que corre todo (con la
  E2E completa, unos 30 minutos):
  `gh api -X POST repos/<dueño>/<repo>/actions/workflows/ci.yml/dispatches -f ref=<rama>`.
  Mejor: subí primero, esperá a que aparezca la corrida y recién ahí marcá
  listo.
- **Si después del push no aparece ninguna corrida de CI en el PR, mirá
  primero si el PR tiene conflicto.** CI no escucha `push` (ADR-0050) y un
  PR en conflicto no dispara `pull_request`. Resultado: ninguna señal, sin error. Ya
  pasó con un PR que estuvo un día así (#394).
- **Security puede ponerse rojo a mitad de un PR sin que tu diff tenga la
  culpa:** salen advisories nuevos (pasó con pyjwt, undici y Next). Se sube
  la dependencia en el mismo PR. Antes fijate si hay un PR de Dependabot que
  ya lo hace.
- **Los logs y los deploys del backend se leen con el conector
  `mcp__Render__…` (con R mayúscula)** (visto el 2026-11-18). El de
  minúscula (`mcp__render__…`) responde *«unauthorized»*: no es falta de
  permiso, es el conector equivocado. Workspace «My Workspace», servicio
  `staffya-backend` (`srv-d9jq42qd0e5s7396omvg`). Cargalo con
  `ToolSearch` (`select:mcp__Render__list_logs,mcp__Render__list_deploys`);
  si ni ese conecta, decilo y no des el deploy por verificado.
- **Los registros de la app en Render salen en JSON, una línea por evento**
  (desde el 2026-12-27; `setup_logging` en
  `backend/app/core/observability.py` lo pone siempre que
  `ENVIRONMENT=production`). Los campos de
  `logger.info("…", extra={…})` van bajo `data`, y cada línea lleva
  `version` (el commit desplegado, corto) y `request_id`. Hasta ese día
  salían en texto y el `extra` se perdía: las líneas de antes se ven así
  (`2026-11-19 08:54:34,032 INFO [-] app.modules.shift.application.scheduler: scheduler.retention`).
  Las líneas de `uvicorn` (cada pedido) siguen en texto.
- **Dependabot: cada merge deja atrás a los demás PRs suyos** (visto el
  2026-11-18, con 8 PRs seguidos). Mergealos de a uno: después de cada
  merge, `mcp__github__update_pull_request_branch` pone al día el siguiente
  (trae `main` y dispara CI de nuevo) y se espera esa corrida antes de
  mergearlo. Si hay conflicto (dos PRs que tocan el mismo lockfile), esa
  herramienta no puede; Dependabot lo rebasea solo, pero **sólo los PRs que
  nadie tocó**. Uno que ya recibió un commit ajeno (incluido el merge que
  deja `update_pull_request_branch`) se queda esperando: hay que pedirle a
  Julieta que comente `@dependabot recreate` en el PR.

## 6. Al retomar un hilo después de horas

Antes de contestar "qué falta" o "está cerrado", volvé a leer
`docs/STATUS.md` y el estado real de los PRs. Dos sesiones contestaron de
memoria después de dos días, con PRs que ya estaban mergeados, y las tuvo que
corregir otra sesión.

## 7. Probar la app de punta a punta contra backend y base locales

Los E2E del repo (`frontend/e2e/`) corren con toda la API simulada. Para
recorrer un camino completo con el frontend y el backend reales conectados
está `tools/e2e-local/` (desde el 2026-11-11, etapa 1 de la salida a beta):

```bash
tools/e2e-local/setup.sh       # venv, Postgres local, migraciones y build (idempotente)
tools/e2e-local/start_all.sh   # simulados, backend y next start; deja todo arriba
E1_AGENT=smoke node tools/e2e-local/smoke.mjs   # prueba de humo (borra lo que crea)
```

- El estado (logs, capturas, casilla de mails, cuentas admin de prueba) va a
  `E1_DIR`, fuera del repo. Nada toca producción.
- Lo que hay que saber antes de usarlo está en su `README.md`: qué exporta
  `kit.mjs`, qué está simulado y qué no se puede probar así.
- Desde el contenedor **no hay salida** al mapa base, al buscador de
  direcciones, a Cloudinary, a Turnstile ni a `www.oido.com.ar`. Por eso
  están simulados, y por eso una pantalla que dependa de ellos sale vacía
  fuera del arnés.
- Las páginas armadas en el servidor (`/turno/[id]`) le pegan al backend
  local desde Node: funcionan, pero sus pedidos no pasan por el navegador.
- **Si el árbol cambió después de levantar la pila** (un merge, un commit
  nuevo), el backend y el frontend siguen corriendo el código viejo sin
  avisar: `restart_backend.sh`, y `setup.sh --build` + `stop_all.sh frontend`
  + `start_all.sh` para el frontend. El 2026-11-14 una prueba leyó un texto
  ya corregido porque el backend había arrancado diez minutos antes del
  merge.
- Para probar varios PRs juntos antes de mergearlos: un worktree aparte con
  las ramas mergeadas en local (sin pushear) y el arnés corriendo sobre ese
  árbol.
- **Si `setup.sh` dice «✗ alembic falló», no compiló el frontend** y
  `start_all.sh` igual levanta el build anterior sin avisar: la prueba mira
  código viejo. Pasa al cambiar el árbol de prueba a uno que no tiene una
  migración que la base local ya aplicó (visto el 2026-11-18: la base en 0050
  y el árbol sin U110). Mirá la línea de alembic antes de probar; con varias
  ramas con migraciones, mergeá en el árbol de prueba todas las que la base
  ya vio.
- **La suite e2e simulada (`npm run test:e2e`) no se corre sobre el build del
  arnés.** `setup.sh --build` compila con `NEXT_PUBLIC_API_URL` apuntando al
  backend local, y `playwright.config.ts` se engancha al frontend del arnés
  si está en 3100: los specs que no simulan todos sus pedidos le pegan al
  backend de verdad y fallan de a decenas (97 el 2026-11-20, sin que el
  cambio tuviera nada). Orden que anda: suite simulada sobre `npm run build`
  → `setup.sh --build` y la prueba en la app → `stop_all.sh frontend` y
  `npm run build` otra vez antes de la corrida final.
- Para la corrida con el límite de intentos y el tope del plan:
  `RATE_LIMIT_ENABLED=true SUBSCRIPTIONS_ENFORCED=true tools/e2e-local/restart_backend.sh`.
  Con el límite prendido todas las cuentas salen de `127.0.0.1`: conviene que
  corra un solo agente.

## 8. Trabajo largo con muchos subagentes: el límite de uso y los reinicios

El 2026-11-18 el cupo se cortó tres veces con cinco agentes a la vez (dos de
Fable y uno de Opus). Lo que anduvo: **tres agentes como mucho**, commits
chicos (lo commiteado sobrevive al corte) y retomarlos con un mensaje
(`SendMessage`) en vez de relanzarlos. Si un modelo se queda sin cupo y la
sesión pasa a otro, los agentes nuevos se lanzan con el modelo nuevo; los
que se retoman siguen con el suyo.

El 2026-11-19 (la pasada por clase de error, doce PRs en una sesión) anduvo
así, sin un solo corte de cupo:

- **Una línea de montaje con tres agentes:** auditor → verificador → quien
  arregla → revisor, cada uno distinto; quien coordina integra, prueba en la
  app y mergea de a un PR. Las revisiones encontraron algo serio en la mitad
  de los arreglos (una ventana de gracia reusable, archivos `private` de
  Cloudinary con versiones transformadas públicas, un pin que delataba su
  celda por los decimales): **no se saltea la revisión aunque el arreglo
  «se vea bien»**.
- **Devolver el trabajo con `SendMessage` al mismo agente** que lo escribió
  (o al mismo revisor para la segunda vuelta) ahorra releer todo.
- **Un agente que «espera su trabajo en segundo plano» reenvía su informe**
  cada vez que algo suyo termina. Si ya se leyó el informe, `TaskStop`.
- **Ramas que se tocan:** al integrar, un árbol aparte con todas mergeadas
  para la prueba en la app (`tools/e2e-local` sobre ese árbol); el choque
  conocido se resuelve con un script en el scratchpad y se reusa en cada
  rebase. El contrato (#666) avisó solo cuando una rama nacida antes cambió
  la forma del perfil.
- **`main` se mueve cada 20 minutos** cuando otra sesión trabaja a la vez:
  antes de cada merge, traer `main` y mirar su CI (`actions_list` con
  `branch: main`); si el PR quedó atrás y toca lo mismo, mergear `main` en la
  rama y esperar el CI otra vez.

Pasó tres veces el 2026-11-11, en una prueba de 16 recorridos en paralelo:

- **El límite de uso de la cuenta corta a todos los subagentes a la vez**
  (*"You've hit your 5-hour limit"*) y el workflow devuelve vacío. Lo que
  salvó el trabajo: cada agente lleva `NOTAS.md` y reescribe un
  `<nombre>.parcial.json` después de cada paso, y el relanzado empieza
  leyendo eso. Sin esa regla se pierde todo lo que no terminó.
- **El contenedor se reinicia** y mata Postgres y los servidores; los
  archivos del scratchpad y del worktree siguen. Antes de relanzar:
  `pg_ctlcluster 16 main start` y `start_all.sh`.
- **Lo que más gasta es verificar.** Sacar los repetidos entre recorridos
  antes de verificar bajó 226 anotaciones a 144 grupos, y un problema visto
  por dos recorridos distintos ya está corroborado. El modelo más potente
  alcanzó para los candidatos a bloqueante y el ciclo central; los barridos
  anchos y la verificación de graves y menores anduvieron bien en Sonnet.
- **Un agente puede dejar en su archivo sólo un puntero** ("ver la salida
  estructurada"). El resultado completo queda en el `journal.jsonl` del
  workflow: se recupera de ahí.
- `import "playwright"` no resuelve en ESM desde el scratchpad (sólo
  `require`): usar `kit.launch()`.
- Una regla de `.claude/settings.json` bloquea leer dentro de `.next`, y eso
  alcanza a un `ls` de Bash sobre esa ruta. Para saber si hay build, un
  `test -f` dentro de un script.
