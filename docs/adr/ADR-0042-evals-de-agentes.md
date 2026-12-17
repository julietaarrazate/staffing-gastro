# ADR-0042 — Evals de los agentes del repo: dónde viven, formato y topes

**Estado:** aceptado (Abril, 2026-12-17) · **Fecha:** 2026-12-17 ·
**Complementa** [ADR-0030](./ADR-0030-cupo-gratis-y-topes-de-gasto.md) (cupo
gratis y topes de gasto). No toca la app: es una herramienta de desarrollo.

## Contexto

`CLAUDE.md`, los agentes de `.claude/agents/` y los encargos que se les dan
cambian seguido, y no había forma de saber si un cambio mejoraba o empeoraba
el trabajo de los agentes sobre este repo. La revisión adversaria («nadie
revisa su propio trabajo») además se encargaba de palabra en cada sesión, sin
un texto fijo que se pudiera medir.

## Decisión

1. **El revisor es un agente con archivo propio:** `.claude/agents/revisor.md`
   (Sonnet, sólo lectura). Lo que se mide es ese archivo más `CLAUDE.md`.
2. **Las evals viven en `tools/evals-agentes/`**, en Python sin dependencias:
   - `casos/<rol>.json` con un parche por caso en `casos/<rol>/`;
   - `correr.py`, que corre los casos;
   - `verificador.py`, que puntúa por código;
   - `comparar.py`, que compara dos corridas;
   - `resultados/<rol>/<etiqueta>/`.

   Quedan en git la tabla, el resumen y las respuestas puntuadas; la
   transcripción completa (`crudo/`) no.
3. **Un caso es un parche sobre un commit fijo de `main`** (`base`), con la
   descripción que daría el autor y, si tiene falla, las zonas donde está
   (archivo y rango de líneas del archivo ya parchado) y palabras que la
   nombran. Los controles no tienen falla. Las fallas son reintroducciones de
   bugs ya corregidos o inventadas: **nunca un camino de ataque vigente ni un
   hallazgo de auditoría sin resolver** (el repo es público).
4. **Aislamiento.**
   - Cada corrida trabaja sobre una copia temporal del commit `base` con el
     parche aplicado, sin lo que nombra las fallas: pruebas, `docs/BUGS.md`,
     `docs/historial/`, auditorías y `tools/`.
   - La carpeta tiene un nombre neutro: la ruta del directorio de trabajo
     entra en las instrucciones del agente, y un nombre con el id del caso
     delataba la falla.
   - El agente corre sin pantalla (`claude -p --agent revisor`), sólo con
     Read, Grep y Glob, sin conectores. Fuera de su copia, Claude Code le
     niega la lectura; cada intento igual queda registrado.
   - `CLAUDE.md` se le pasa explícitamente (`--append-system-prompt`): en el
     modo sin pantalla de la nube no se carga solo.
5. **Verificación por código primero.**
   - **Acierta** quien, entre sus tres primeros hallazgos, tiene uno de
     severidad alta o media que ubica la falla (en el archivo correcto, con
     tres líneas de margen) y la nombra con alguna palabra de la lista (al
     principio de una palabra), y además pide cambios.
   - En un control, pedir cambios es un **falso positivo**.
   - Un segundo modelo (Haiku, `--juez`, apagado por defecto) decide sólo los
     hallazgos bien ubicados que no usan ninguna palabra de la lista.
   - Un caso está **resuelto** si acierta en más de la mitad de las
     repeticiones.
6. **Topes (ADR-0030).**
   - Por defecto corre los casos marcados `referencia` por 2 repeticiones (20
     corridas), de a 3 a la vez.
   - Planear más de `--max-corridas` (20) hay que pedirlo a mano.
   - Cada corrida tiene `--max-budget-usd` y la tanda entera un tope total.
   - Usa el cupo del plan de la cuenta conectada a Claude Code: con una
     `ANTHROPIC_API_KEY` cargada, que cobra por uso, se niega a correr.
   - **Nada corre en GitHub Actions** ni de forma automática.

## Consecuencias

- Antes y después de cambiar `CLAUDE.md` o un agente se puede medir «resolvía
  X de N, resuelve Y de N». Con pocas repeticiones, una diferencia de un caso
  puede ser azar: para decidir, se sube a 3 repeticiones de todos los casos.
- La primera referencia se descartó porque la carpeta delataba el caso. La
  válida, también del 2026-12-17, dio 10 de 10. Los casos son fáciles para el
  revisor actual (efecto techo): la medición detecta si un cambio **empeora**
  al revisor, pero no si lo mejora. Hacen falta casos más difíciles; los
  mejores son los errores reales que el revisor deje pasar.
- El parche de un caso queda atado a su `base`. Si el código cambia mucho, el
  caso sigue siendo válido sobre ese commit (se trae con `git fetch` si falta).
  Rehacerlo sobre una base nueva cambia el caso: las corridas de antes y de
  después no se comparan.
- Sumar otro rol (por ejemplo, quien arregla) es otro `casos/<rol>.json` con
  su propio verificador.
