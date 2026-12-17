# EVALS_AGENTES.md — Medir si un cambio de instrucciones mejora a los agentes

Para saber si un cambio en `CLAUDE.md` o en un agente de `.claude/agents/`
mejora o empeora su trabajo. Hoy cubre al **revisor adversario**
(`.claude/agents/revisor.md`). Decisión y topes:
[ADR-0042](../adr/ADR-0042-evals-de-agentes.md).

## Qué hace

`tools/evals-agentes/casos/revisor.json` tiene 20 casos sobre un commit fijo
de `main`:
- **15 casos con falla:** un diff chico con una falla plantada (por ejemplo,
  un estado leído después de cancelar, una ruta que revela si un email
  existe o un tope que nunca corta).
- **5 controles:** diffs correctos, donde el revisor tiene que aprobar.

`correr.py` corre cada caso en una copia aislada del repo, varias veces, con
`claude -p` y sólo Read, Grep y Glob. `verificador.py` puntúa por código si
nombró el archivo, la línea y la falla. La tabla queda en
`tools/evals-agentes/resultados/revisor/<etiqueta>/tabla.md`.

## Cómo correrlo

Desde la raíz del repo, en una sesión de Claude Code (usa el cupo del plan de
la cuenta conectada; no corre con una `ANTHROPIC_API_KEY` cargada).

Chequear el dataset, sin modelo y sin gasto:

```bash
python3 tools/evals-agentes/correr.py --verificar
```

```bash
python3 -m unittest discover tools/evals-agentes/tests
```

La corrida por defecto: los 10 casos de referencia por 2 repeticiones, o sea
20 corridas. Con Sonnet son unos 5 a 12 segundos cada una:

```bash
python3 tools/evals-agentes/correr.py --instrucciones trabajo --etiqueta despues-de-mi-cambio
```

- `--instrucciones` toma `CLAUDE.md` y el agente de una versión de git
  (`origin/main`, un sha) o del disco (`trabajo`, para probar un cambio sin
  commitear). El código de los casos no cambia: siempre es su `base`.
- Si se corta, se vuelve a lanzar con la misma `--etiqueta` y sigue donde
  quedó.
- Más corridas: `--todos --repeticiones 3 --max-corridas 60`. Pasar de 20 es
  una decisión de Julieta o de Abril (ADR-0030); anotá en el PR quién la
  autorizó.
- `--juez` suma un segundo modelo (Haiku) sólo para los hallazgos bien
  ubicados que no usan ninguna palabra esperada. Apagado por defecto.

Comparar antes y después (sin modelo):

```bash
python3 tools/evals-agentes/comparar.py revisor/referencia-2026-12-17 revisor/despues-de-mi-cambio
```

Dice «resolvía X de N, resuelve Y de N» y marca caso por caso qué mejoró o
empeoró. Con 2 repeticiones, un caso de diferencia puede ser azar: antes de
decidir por un caso, repetí con `--repeticiones 3`.

## Cómo sumar un caso

Cada error real que el revisor deje pasar (o cada falso positivo) se suma al
dataset. Antes de agregarlo, confirmá que la falla ya está **corregida en
`main`** o que es inventada: nunca un camino de ataque vigente ni un hallazgo
de auditoría abierto (el repo es público).

1. Armá un worktree en el commit `base` del JSON:
   ```bash
   git worktree add ../staffya-caso <base>
   ```
2. Escribí el cambio con la falla (o el control correcto), como lo habría
   escrito el autor.
3. Guardá el diff y volvé el worktree a su estado:
   ```bash
   git -C ../staffya-caso diff > tools/evals-agentes/casos/revisor/<id>.diff
   ```
   ```bash
   git -C ../staffya-caso checkout -- .
   ```
4. Agregá la entrada en `casos/revisor.json`:
   - `id`, `titulo` y `fuente` (de dónde sale: el bug, la prueba de regresión
     o «inventado»);
   - `encargo`: la descripción del autor. Que suene plausible; no la delates;
   - `parche`: la ruta del diff;
   - `falla`: `descripcion`, `zonas` (archivo y rango `desde`/`hasta` de
     líneas en el archivo **ya parchado**) y `nombra` (palabras sin tildes, en
     minúsculas, que una descripción correcta usaría). En un control, `falla`
     es `null`;
   - `referencia`: si entra en la corrida por defecto. Si lo marcás, sacá
     otro para que la referencia siga en 10 casos y 20 corridas.
5. Corré `--verificar`: confirma que el parche aplica y que cada zona cae
   dentro del parche.
6. Si la falla vive en un archivo de `excluir` (por ejemplo, una prueba), el
   caso no se puede armar así: elegí otro.

Cambiar la `base` de un caso, o un caso de referencia, hace que las corridas
de antes y de después no se comparen. Si hace falta, hacé una referencia nueva
con las instrucciones de `main` y comparalas contra esa.

## Cómo se lee la tabla

| Columna | Qué cuenta |
|---|---|
| Aciertos | Corridas que, entre sus tres primeros hallazgos, tienen uno de severidad alta o media en el lugar de la falla (archivo, línea ± 3), que la nombra (una palabra de `nombra` al principio de una palabra de la descripción), y que pidieron cambios. En un control, las que aprobaron. |
| Ubicó la línea | Señaló el lugar aunque no usara ninguna de las palabras esperadas: si es mucho más que «Aciertos», revisá `nombra` o usá `--juez`. |
| Falsos positivos | Controles en los que pidió cambios. |
| Sin respuesta | Corridas que terminaron sin la respuesta estructurada. Las que se cortaron sin resultado (cupo, timeout) no cuentan como hechas: se reintentan al retomar con la misma `--etiqueta`. |
| Resuelto | Acertó en más de la mitad de las repeticiones. «Incompleto» si le faltan corridas. |
| USD | Precio de lista que informa Claude Code. Sale del cupo del plan; no es un cargo aparte. |

## Referencia vigente

[`resultados/revisor/referencia-2026-12-17/tabla.md`](../../tools/evals-agentes/resultados/revisor/referencia-2026-12-17/tabla.md)
(instrucciones con huella `33d061974f`, dataset `8c2cd844fd`, Sonnet):
**10 de 10 resueltos, 20 aciertos en 20 corridas, sin falsos positivos ni
intentos de leer fuera de la copia**, unos 3 a 10 segundos por corrida.

Es un techo. Sirve para ver si un cambio de `CLAUDE.md` o del agente
**empeora** al revisor, pero todavía no para ver si lo mejora (ADR-0042,
«Consecuencias»). Además, la lista de qué buscar del revisor se escribió
junto con los casos, así que el número es optimista.

Antes hubo una referencia que se descartó (también 10 de 10): la
carpeta de cada corrida se llamaba como el caso (`/tmp/evals-api-url-localhost-…`),
y esa ruta entra en las instrucciones del agente, así que el revisor veía el
nombre de la falla o que era un control. Lo encontró la revisión adversaria
del script. Ahora la carpeta tiene un nombre neutro (`/tmp/evals-…`).

## Cuidados

- **Los controles solos no dicen nada.** Un revisor que aprueba todo resuelve
  todos los controles. La tasa de falsos positivos se lee junto con las
  fallas resueltas.
- **El agente no puede leer fuera de su copia.** En el modo sin pantalla,
  Claude Code niega Read y Grep fuera de la carpeta. Igual, cada intento queda
  en `salio_de_la_copia` y `permisos_negados`, y la tabla avisa.
- **Retomar sólo con lo mismo.** `meta.json` guarda dos huellas: la de las
  instrucciones (`CLAUDE.md` y el agente) y la del dataset (casos, parches,
  prompt, verificador, modelo y juez). Con la misma `--etiqueta` y otra huella,
  frena. `comparar.py` avisa si la huella del dataset cambió entre las dos
  corridas.
- **Lo que queda público.** Las respuestas del revisor
  (`resultados/**/corridas.jsonl`) y los casos describen fallas de
  autorización, enumeración y datos personales. Son regresiones hipotéticas
  sobre código ya corregido. Si alguna vez una de esas fallas volviera a estar
  vigente en `main`, se saca el caso del repo hasta corregirla.
