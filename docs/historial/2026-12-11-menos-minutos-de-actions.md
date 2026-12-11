# Menos minutos de GitHub Actions, para poder pasar el repo a privado

**Pedido:** Julieta quiere el repositorio privado ya (el código, las
auditorías y la lista de pendientes de seguridad estaban a la vista), sin
resignar los controles de seguridad y gastando los menos minutos posibles.

**El problema:** en un repo privado el plan gratis da 2.000 minutos de
Actions por mes. Medido por la API, del 4 al 10/12 se usaron 2.198 en una
semana: E2E 892, pytest 435, build 205, los cuatro controles de seguridad
412 y las dos tareas de guarda 254. Un cuarto del total (555) era repetir
todo sobre `main` después de cada merge.

**Qué cambió:**

- `.github/workflows/ci.yml`: las pruebas pesadas (pytest, build, E2E) no
  corren con el PR en borrador; corren al marcarlo listo para revisión, en
  cualquier PR que no sea borrador y a mano. Se quitó la corrida de `push` a
  `main`. Dos subidas seguidas al mismo PR cancelan la corrida vieja.
- `.github/workflows/security.yml`: los cuatro controles (gitleaks,
  pip-audit, npm audit, Semgrep) pasan de cuatro máquinas más una de guarda
  a una sola, con los mismos comandos. Corre en cada PR, también en
  borrador, y todos los lunes sobre `main`. Se quitó la corrida de `push` a
  `main`. Semgrep se instala con `pipx`, aparte del Python de la app, para
  que `pip-audit` siga viendo sólo las dependencias de la app.
- `.github/dependabot.yml`: las actualizaciones de versión se agrupan en un
  PR semanal por área (backend, frontend, actions). Las de seguridad siguen
  sueltas.
- `CLAUDE.md`, `docs/reference/SESION_CLOUD.md`,
  `docs/foundation/ARCHITECTURE.md`, `docs/reference/SECURITY.md` y el
  tablero: la secuencia de cierre de PR pasa a ser «listo para revisión →
  pruebas completas en verde → sí de Julieta → merge».

**Por qué así:** se saltean las pruebas sólo cuando el PR está explícitamente
en borrador; cualquier otra situación corre (falla hacia correr). La corrida
de `pull_request` ya prueba el merge de la rama dentro de `main`, así que
repetirla después del merge no agregaba señal salvo que `main` hubiera
cambiado en el medio, y ese caso queda cubierto por la regla de actualizar la
rama. La corrida semanal de seguridad es una mejora: un aviso nuevo en una
librería aparece sin que cambie el código, y antes sólo se veía al subir algo.

**Cómo se probó:** `actionlint` 1.7.7 sobre los dos workflows, sin avisos;
YAML válido en los tres archivos. El comportamiento real (que el borrador
saltee las pruebas y que «listo para revisión» las dispare) se comprueba en
el propio PR, que toca `ci.yml` y por eso corre todo.

**Queda abierto:** pasar el repo a privado (panel), comprobar los despliegues
de Render y Cloudflare después de eso, medir una semana de consumo. Los
cuatro nombres de control viejos dejan de existir; el nuevo es «Seguridad
(gitleaks, pip-audit, npm audit, Semgrep)». Las máquinas gratis de un repo
privado pueden ser más chicas que las de uno público: si las pruebas tardan
más, el siguiente paso es acortarlas (pytest en paralelo, E2E por área).

**Después del merge (#816):** en el PR en borrador corrieron sólo «Detectar
cambios» y Seguridad (83 y 96 segundos); al marcarlo listo para revisión
corrió todo y terminó en verde (pytest 1.158 s, E2E 732 s, build 175 s).
Sobre `main` ya no corrió CI ni Security; Cloudflare publicó la web y la web
y la API respondieron 200. Dependabot volvió a correr con la configuración
agrupada. Julieta decidió privatizar al final, después de cerrar los
pendientes de seguridad que más pruebas corren; el orden quedó en el
tablero de la beta.
