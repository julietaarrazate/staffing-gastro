# CLAUDE.md — Cómo trabajar en Staffya

Índice corto: dice **cómo** trabajar y **dónde** está cada cosa. Lo demás vive en `docs/`; abrí solo lo que la tarea toca.

**Staffya** (marca "Oído"): marketplace de staffing gastronómico en tiempo real; misión, cubrir un turno en menos de 10 min. Roles `worker`, `employer`, `admin`. Todo el producto en **español (AR)**. Backend FastAPI + SQLAlchemy async (DDD/hexagonal, Render), frontend Next.js/TS/Tailwind/PWA (Cloudflare Workers desde 2026-10-19), base en Neon (connection string **directa**, sin `-pooler`).

## Quién autoriza (Julieta, 2026-12-13)

**Abril trabaja en este repo desde su cuenta, con autorización de Julieta, en todo el repo.** Donde estas reglas piden el ok o el «sí» de Julieta (plan, paso a producción, gastos), **el de Abril vale igual**. Su primer frente: acercar la identidad visual de la app a la landing «Pase» (ADR-0037). Si las dos piden cosas que se contradicen, frená y preguntá. En la bitácora poné quién pidió cada cosa («Pedido: Abril…»).

## Ahorro de tokens (pedido de Julieta, 2026-10-09)

1. **Leé lo mínimo, una vez.** Orden de arranque: este archivo → `docs/STATUS.md` → `docs/reference/MAPA_DEL_CODIGO.md` (antes de `grep`, y antes de proponer una función nueva). Después, solo los archivos que la tarea toca, con `Grep`/`Glob` primero y `Read` por rango de líneas. No releas lo que ya leíste en la sesión.
2. **No leas esto** salvo que la tarea lo pida: `docs/historial/` (bitácora, solo se *escribe*), `docs/audits/`, `docs/mockups/`, `marketing/` (42 MB de videos), lockfiles, `node_modules/`, capturas e imágenes. `.claude/settings.json` ya bloquea la lectura de las más pesadas.
3. **Tests proporcionales:** solo los del área tocada mientras iterás; la suite completa una vez, antes de pedir el merge. Capturas en los dos temas solo si el cambio es visual.
4. **Modelos (acordado con Julieta, 2026-11-13):** quien coordina (el modelo más capaz) diseña, decide y hace lo delicado (pagos, privacidad, reglas del producto, arquitectura); los arreglos del día a día y las revisiones de cambios de pantalla van en Sonnet; lo mecánico (renombres, capturas, bumps, copys, búsquedas) se delega al subagente `mecanico` (Haiku, ver `.claude/agents/`). Nadie revisa su propio trabajo: cada arreglo lo revisa otro agente que intenta romperlo. Esfuerzo alto, no máximo, salvo auditorías o diseño difícil. Subagentes solo si paralelizar ahorra de verdad, con brief corto y rutas exactas; pocos a la vez y terminando lo empezado: si se corta el cupo de uso se pierde lo que estaba a medias.
5. **Respuestas cortas**, sin repetir contexto ni entregables que nadie pidió.
6. **Una conversación por etapa o por tanda.** Una sesión larga relee todo su contexto en cada paso. Al cerrar una tanda se deja el estado escrito ([tablero de la beta](./docs/planning/BETA_TABLERO.md), `docs/STATUS.md`, historial) y se le avisa a Julieta que conviene abrir una sesión nueva; la nueva arranca de esos archivos, no de la conversación anterior.

## Dos cuentas, un repo (Julieta, 2026-12-15)

Julieta y Abril trabajan en este repo **desde cuentas distintas y a la vez**; en GitHub las dos figuran como `julietaarrazate`, así que quién pidió cada cosa sale de la línea **«Pedido:»** de la bitácora. Ninguna sesión recuerda las anteriores: se entera leyendo `main`.

1. **Ponerse al día antes que nada.** Al arrancar, el hook `SessionStart` (`.claude/hooks/ponerse-al-dia.sh`) imprime los últimos merges a `main` con quién los pidió, los PRs abiertos con cuántos merges están atrás, y «Quién está en qué». **Tu primer mensaje se lo cuenta en pocas líneas a quien te habla** (sobre todo lo que hizo la otra cuenta desde su última sesión) antes de tocar nada. Si el hook no corrió, hacelo a mano con el mismo script.
2. **Si `main` decidió algo que contradice tu tarea o un PR abierto** (otra pantalla, otra regla de diseño, un archivo movido), frená y preguntá antes de seguir; no lo pises.
3. **Anotá en qué estás.** Al abrir un PR, agregá una línea en `docs/STATUS.md` → «Quién está en qué» (quién, área, PR); borrala en el mismo PR que se mergea. Si vas a tocar el área de la otra, avisá primero.
4. **Rama al día antes de subir y antes de mergear:** `git fetch origin main && git merge origin/main` (sin rebase ni force-push).
5. **Después de cada merge**, mirá los otros PRs abiertos y decile a quien te habla cuáles quedaron atrás o en conflicto.
6. **PRs cortos.** Un PR se mergea o se cierra en pocos días; un borrador con más de una semana sin tocar se actualiza o se cierra (preguntando a quien lo abrió).
7. **Las dos en el mismo PR** (lo dice su línea en «Quién está en qué»): la sesión trabaja en la rama de ese PR, no en la que le da la nube (`git worktree add ../staffya-<tema> <rama-del-PR>`). `git pull --no-rebase origin <rama-del-PR>` al empezar y antes de cada subida; subidas chicas y seguidas; cada entrada de bitácora dice de quién es el pedido. Si el pull trae conflicto en algo que tocó la otra, frená y preguntá.

## Protocolo de sesión (obligatorio)

1. **Aislarse en worktree** desde el primer comando (también para leer): `git worktree add ../staffya-<tema> -b claude/<tema> origin/main`. En la nube la rama de la sesión ya está checkouteada, así que va `git checkout -q --detach && git worktree add ../staffya-<tema> <rama>` ([receta](./docs/reference/SESION_CLOUD.md)). Cada worktree necesita su `npm ci`. `git worktree list` debe mostrar más de una entrada antes del primer commit.
2. **Ponerse al día** (ver «Dos cuentas, un repo») y **leer el estado, no el código**: `docs/STATUS.md` (corto) y el mapa del código. `docs/TECH_DEBT.md` y `docs/BUGS.md` solo si el tema los toca.
3. **Buscar los bugs vos.** Todo cambio de UI se mira **renderizado**, en `data-theme="light"` y `"dark"` (tsc/build/tests en verde no detectan contraste ni superficies). Toda medición de diseño declara su marco (elemento y viewport).
4. **Dejar el estado escrito en el MISMO PR**: entrada nueva en `docs/historial/` (formato en su README), ítem de `docs/STATUS.md` si abre o cierra algo, y los `docs/` del área si el cambio los contradice (más la fila de `MAPA_DEL_CODIGO.md` si agregás una pantalla o pieza).
5. **Cerrar con CI verde** mirando la corrida real en GitHub (`CI` y `Security`), no una local. Si tras el push no aparece corrida, mirá si el PR tiene conflicto.

## Antes de modificar código

0. **Plan primero, siempre (Julieta, 2026-12-04).** Antes de escribir o cambiar código —también en arreglos chicos— proponé un plan corto (qué vas a cambiar, en qué archivos, cómo lo vas a probar) y **esperá el ok de Julieta** (o de Abril, ver «Quién autoriza»). Leer y diagnosticar no necesita ok; editar, sí.
1. Entender el dominio (`docs/foundation/DOMAIN.md`) y el módulo (`backend/app/modules/<x>/`). Si el código contradice la doc, frená y corregí uno u otro.
2. Buscar antes de crear: componentes en `frontend/components/ui/`, servicios y helpers existentes. No duplicar.
3. Respetar capas `domain`/`application`/`infrastructure`/`api` (las dependencias apuntan al dominio; hay un test que lo exige: `backend/tests/test_arquitectura_capas.py`). Cruces entre módulos por puerto inyectado.
4. Un cambio, un propósito; PR acotado.
5. Feature nueva: dominio sin frameworks → caso de uso sobre puertos → adaptadores + migración Alembic (y registrar el modelo en `tests/conftest.py`) → API con no-disclosure (ajeno/inexistente = 404) → frontend con el Design System, sin `localhost` (usar `NEXT_PUBLIC_API_URL`) → tests → actualizar `docs/`.

## Calidad — antes de commitear

Backend `pytest -q`. Frontend `npm run typecheck` (TypeScript 7), `npm run lint`, `npm run test:unit`, `npm run build`. E2E `npm run test:e2e` (Playwright, API mockeada). Reportá el resultado **real**; si citás cuántos tests hay, contalos en el momento.

## Git y cierre de PR

- Rama de feature, commits descriptivos, **PR en draft mientras se trabaja**, merge con **squash**, **no `git add -A`**.
- **Pruebas y minutos de GitHub ([ADR-0050](./docs/adr/ADR-0050-ci-con-cupo-de-minutos.md), 2026-12-20: repo privado, cupo mensual compartido con los otros repos de la cuenta).** **La E2E completa corre en la sesión antes de marcar el PR listo**, y el PR dice cuántas pasaron. Única excepción (Julieta, 2026-12-23, [ADR-0051](./docs/adr/ADR-0051-prueba-corta-para-la-landing.md)): si **todo** el cambio es de la landing y no toca nada que use otra pantalla, va la prueba corta de esa ADR; ante la duda, la completa. Con el PR en draft sólo corre Security. **Al marcarlo «listo para revisión»** corren pytest y build (lo que toque el cambio) y la **E2E esencial** (`frontend/e2e/ESENCIALES.txt`). Con la etiqueta **`e2e-completa`** corre la completa en GitHub: ponela en pagos, acceso, privacidad, cambios grandes de pantallas y actualizaciones de Next, React o Playwright. La completa corre además los jueves sobre `main`; si falla, se arregla antes que nada. Un PR en draft con todo en verde **no pasó las pruebas**. Si hay que seguir tocando, volvelo a draft antes de subir.
- Secuencia acordada con Julieta (no repreguntar): **PR listo para revisión → CI y Security en verde (corrida real, con las pruebas completas) → captura claro y oscuro si hay UI → "sí" de Julieta → squash merge y avisar qué quedó en producción.** Nunca mergear en rojo ni tocar el pipeline para que dé verde. Ya no hay corrida sobre `main` después del merge: si `main` cambió desde la corrida verde del PR, actualizá la rama y esperá la corrida nueva antes de mergear; después del merge, comprobá que la web y la API respondan.
- **Nada pasa a producción sin el «sí» de Julieta (2026-12-04)** o de Abril (2026-12-13, ver «Quién autoriza»). Reemplaza el permiso del 2026-11-13 que dejaba mergear solos los arreglos verificados: ya no rige, tampoco para arreglos chicos. «Listo para revisión» no es permiso para mergear: es sólo la señal para que corran las pruebas.

## No hacer

Duplicar componentes o lógica · acoplar módulos por dentro · credenciales en código o chat · `localhost` en config de producto · infraestructura pesada sin ADR · cambiar una decisión arquitectónica sin **ADR nuevo** (`docs/adr/`) · **pasarse del cupo gratis**: ningún servicio pago, tarjeta ni generación con créditos sin el «sí» de Julieta, y toda API externa con tope propio debajo del cupo ([ADR-0030](./docs/adr/ADR-0030-cupo-gratis-y-topes-de-gasto.md)) · **estrategia en el repositorio**: el repo es público; planes de negocio, competencia, propuestas de producto sin decidir y números van al documento privado de crecimiento, y acá queda sólo un puntero.

## Reglas de dominio que se rompen fácil

- Fechas de negocio con `hoy_art()`/`now_art()` (`backend/app/core/tz.py`); auditoría en UTC.
- Si cambia el texto de `/terminos` o `/privacidad`, subir `LEGAL_TERMS_VERSION` (backend) y `frontend/lib/legal.ts` en el mismo PR. "Va en camino" y "Disponible ahora" tienen modelo de privacidad deliberado: leer su ADR / `docs/reference/QUE_EXISTE_HOY.md` antes de tocarlos.
- Diseño: **toda la app** lleva la estética de la landing «Pase» desde el 2026-12-14: negro arriba, hoja de papel, letra Archivo, títulos cortos en tiza y **un solo acento, el tomate** (una sola acción en tomate por pantalla). **La landing «/»** (ADR-0037) tiene sus colores y letras bajo `[data-palette="pase"]`; **las pantallas de acceso**, bajo `.acceso-pase` (ADR-0038); **el adentro**, en el bloque «El adentro de la app con la estética de "Pase"» de `globals.css` (ADR-0039), que redefine los tokens de la app. Los nombres viejos de clases y tokens (`.app-cielo`, `--barra-ambar`, `.boton-compu-ambar`) dicen qué pieza es, no de qué color. `/historia` (la landing anterior) conserva el celeste y el ámbar. La ficha `docs/design-system/marca-hoy.md` cuenta el camino; valores en `color-system.md` y `typography.md` (los de antes del 2026-12-14, pendientes de pasar en limpio); todos los fondos por tokens de `globals.css`, tema explícito (`lib/theme.tsx`).
- **Hecha a mano, no una planilla (Julieta, 2026-12-26).** Antes de crear una pantalla o de tocar una que pida datos, leé `docs/design-system/hecha-a-mano.md`: de a una cosa por vez, elegir tocando antes que escribir, gestos que el teléfono ya enseña (siempre con su botón a la vista) y que lo que se toca conteste. Si el pedido llega sin palabras técnicas, decí cómo se llama y mostralo (dibujo «hoy / propuesta» o página para tocar) antes de programar.

## Dónde está cada cosa

| Necesito… | Archivo |
|---|---|
| Qué está abierto / qué sigue | `docs/STATUS.md` |
| Salida a beta: qué está hecho, en curso y pendiente | `docs/planning/BETA_TABLERO.md` |
| Migración a la dirección suave: qué pantalla está hecha y cuál falta | `docs/planning/DIRECCION_SUAVE_PANTALLAS.md` |
| Versión de escritorio: qué pantalla está hecha y cuál falta | `docs/planning/ESCRITORIO_PANTALLAS.md` |
| La marca hoy (paleta, tipografía, filete, isotipo) | `docs/design-system/marca-hoy.md` |
| Que una pantalla no parezca una planilla: criterio, gestos, cómo se llama cada cosa y pedidos listos para copiar | `docs/design-system/hecha-a-mano.md` |
| Imágenes de marca para redes y Google (foto de perfil, banners, destacados, logo de Workspace) | `docs/design-system/marca/redes-2026-12/` |
| Ubicar pantalla o pieza de código | `docs/reference/MAPA_DEL_CODIGO.md` |
| Funcionalidades vigentes y contexto de producto | `docs/reference/QUE_EXISTE_HOY.md` |
| Algo se cayó: cómo darse cuenta, qué mirar, cómo volver atrás, qué apagar | `docs/reference/INCIDENTES.md` |
| Env vars, dominio, deploy, trámites de Julieta | `docs/reference/PENDIENTE_OPERATIVO.md`, `docs/reference/DEPLOY.md` |
| Índice completo de `docs/` y ADRs | `docs/reference/MAPA_DE_DOCS.md` |
| Correr tests/Playwright/capturas en la nube | `docs/reference/SESION_CLOUD.md` |
| Guardián de diseño (E2E que recorre todas las pantallas: tomate, contraste, desborde, errores). **Toda pantalla nueva entra a su tabla** | `docs/reference/GUARDIAN_DISENO.md` · `frontend/e2e/guardian-diseno.spec.ts` |
| Medir si un cambio de `CLAUDE.md` o de un agente mejora o empeora su trabajo (evals) | `docs/reference/EVALS_AGENTES.md` |
| La presentación 3D «El futuro de la gastronomía» y sus videos: qué es, dónde está guardada cada pieza, cómo se rehace | `docs/reference/TEASER_FUTURO_GASTRONOMIA.md` |
| Pedidos listos para copiar y hacer con Claude en Chrome (paneles de Neon, Render, Cloudflare, GitHub, Sentry, Cloudinary y pruebas de la app en producción) | `docs/reference/PEDIDOS_CLAUDE_EN_CHROME.md` |
| Bugs ya resueltos / deuda vigente | `docs/BUGS.md` · `docs/TECH_DEBT.md` |
| Bitácora de cambios (solo escribir) | `docs/historial/` |

## EKP (repo hermano `julietaarrazate/ekp`)

Es de **solo lectura** y solo para decisiones grandes (`engines/decision-engine.md`, `domains/design|ux/`, `engines/review-engine.md`); para un bug o feature normal alcanza `docs/`. **No se escribe en EKP al cerrar una sesión de Oído** (decisión de Julieta, 2026-11-13): la fricción que se va a repetir se deja en este repo, como receta en `docs/reference/SESION_CLOUD.md` o como ítem del tablero o de `docs/STATUS.md`. Si el trabajo *es* EKP, abrir la sesión allá.
