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
  - `verificador.py` puntúa por código (16 pruebas) y `comparar.py` compara
    antes y después.
- **Piloto y primera referencia, descartados.** El piloto (2 corridas) y
  la referencia (10 casos × 2 repeticiones) dieron todo bien: 20 aciertos en
  20, sin falsos positivos y con un costo equivalente de USD 1,04 a precio de
  lista, salido del cupo del plan. La revisión adversaria del script encontró
  que **la carpeta de cada corrida se llamaba como el caso**, y esa ruta entra
  en las instrucciones del agente: el revisor veía el nombre de la falla o que
  era un control. Se sacaron los resultados.
- **Arreglos de esa revisión:**
  - la carpeta de cada corrida tiene un nombre neutro;
  - se registran los intentos de leer fuera de la copia (Claude Code ya los
    niega en este modo);
  - las palabras que nombran cada falla son más específicas y cuentan sólo al
    principio de una palabra («dia» ya no cuenta en «media»);
  - un hallazgo de severidad baja no cuenta;
  - una corrida cortada sin resultado se reintenta al retomar, en vez de
    quedar como fallo;
  - el tope total se reserva antes de lanzar cada corrida, así no se pasa con
    corridas en paralelo;
  - se rechazan también los otros proveedores que cobran por uso;
  - `meta.json` guarda una huella de las instrucciones y otra del dataset, y
    `comparar.py` avisa cuando no son comparables;
  - un control que dejaba un comentario desactualizado se cambió por otro
    limpio.
- **Referencia válida** (Pedido: Abril, 2026-12-17; 10 casos × 2
  repeticiones): **10 de 10 resueltos, 20 aciertos en 20, sin falsos
  positivos**. Todas las carpetas tuvieron nombre neutro, y ninguna corrida
  intentó leer fuera de su copia. Costo equivalente: USD 1,07, del cupo del
  plan.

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

- **Efecto techo.** La referencia válida también acierta todo: la medición
  detecta si un cambio empeora al revisor, pero no si lo mejora. Hacen falta casos
  más difíciles, y los mejores son los errores reales que el revisor deje
  pasar. Quedó como ítem en `STATUS.md`.
- **Número optimista.** La lista de qué buscar del revisor se escribió en la
  misma sesión que los casos.
- **Sin correr todavía:**
  - los 10 casos fuera de la referencia (20 corridas más);
  - una corrida con un revisor «flojo», que confirme que la medición
    distingue una versión peor.
