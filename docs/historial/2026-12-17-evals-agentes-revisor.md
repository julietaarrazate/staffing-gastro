# Evals chicas para el revisor adversario (#877)

**Pedido:** Abril (2026-12-16): poder medir si un cambio en `CLAUDE.md`, en un
agente de `.claude/agents/` o en el encargo de un revisor mejora o empeora el
trabajo de los agentes sobre este repo. Primer alcance: el revisor
adversario. Tarea aparte de la Tanda 1 de capacidad del alta.

**Qué cambió:**

- **`.claude/agents/revisor.md`.** El revisor adversario pasa a tener su
  propio archivo: Sonnet, sólo lectura, con la consigna de intentar romper el
  cambio, citar archivo y línea con el escenario, y no inventar. Hasta ahora
  su encargo se improvisaba en cada sesión.
- **`tools/evals-agentes/`** ([ADR-0042](../adr/ADR-0042-evals-de-agentes.md),
  [guía](../reference/EVALS_AGENTES.md)):
  - 20 casos sobre el commit `9991da7` de `main`: 15 con una falla plantada y
    5 controles correctos. Las fallas son reintroducciones de bugs ya
    corregidos (de `docs/BUGS.md` y de las pruebas de regresión) o
    inventadas.
  - `correr.py` corre cada caso en una copia aislada con `claude -p`, sólo con
    Read, Grep y Glob, y repite cada caso varias veces. Topes: 20 corridas
    por defecto, tope por corrida y tope total; no corre con una clave de API
    paga.
  - `verificador.py` puntúa por código (13 pruebas) y `comparar.py` compara
    antes y después.
- **Piloto** (2 corridas) y **referencia** (10 casos × 2 repeticiones = 20
  corridas): **10 de 10 resueltos, 20 aciertos, 0 falsos positivos, 0 lecturas
  fuera de la copia**, unos 5 a 12 segundos por corrida. El costo equivalente
  fue de USD 1,04 a precio de lista, salido del cupo del plan.

**Por qué así:**

- **El revisor primero**, porque es el rol donde «acertó» se decide por
  código: si nombró el archivo, la línea y la falla.
- **`CLAUDE.md` se le pasa explícitamente** al agente: en el modo sin pantalla
  de esta nube no se carga solo (probado con una clave puesta sólo en
  `CLAUDE.md`).
- **Las corridas son menos de las planeadas.** Abril pidió 20 corridas de
  referencia en vez de 60 y ver el piloto antes de seguir.
- **Se descartó:**
  - un servicio de evals externo, por el cupo gratis (ADR-0030);
  - correr en GitHub Actions, que no se autorizó.

**Queda abierto:**

- **Efecto techo.** Con estos casos, el revisor acierta todo: la medición
  detecta si un cambio lo empeora, pero no si lo mejora. Hacen falta casos
  más difíciles, y los mejores son los errores reales que el revisor deje
  pasar. Quedó como ítem en `STATUS.md`.
- **Número optimista.** La lista de qué buscar del revisor se escribió en la
  misma sesión que los casos.
- **Sin correr todavía:** los 10 casos fuera de la referencia (20 corridas
  más) y una corrida con un revisor «flojo» que confirme que la medición
  distingue una versión peor.
