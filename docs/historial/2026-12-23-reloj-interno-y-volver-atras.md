# El reloj interno no se para, y volver a una versión anterior anda

**Pedido:** Julieta (2026-12-23), primera tanda de la auditoría previa a la beta
(puntos 5 y 14 del informe).

## Qué pasaba

- **El reloj interno** (el scheduler: recordatorios, ausencias, cierres) daba
  error en cada pasada en la que hubiera una invitación esperando respuesta.
  Comparaba una fecha con zona horaria contra otra sin zona: en Postgres es un
  error, en SQLite no. Las pruebas corrían en SQLite, así que daban verde.
- Si en esa misma pasada fallaba además otro control, la tarea **moría en
  silencio** hasta el próximo deploy: sin recordatorios, sin ausencias, sin
  cierres, y con la app andando como si nada.
- Un turno con un problema dejaba sin atender a los que venían después.
- **Volver atrás no andaba** si el deploy malo había cambiado la base: la
  versión anterior no arrancaba.

## Qué cambió

| Qué | Dónde |
|---|---|
| Las fechas se comparan siempre en la misma forma, en UTC | `core/dt.py` (`naive` convierte en vez de recortar), `scheduler.py` (`_earlier`, `_seconds_until`) |
| Cada turno falla por separado: se registra, se sigue con los demás y se reintenta a los 5, 10, 20 y 30 minutos | `scheduler.py` (`_act`); la ronda de invitaciones pasa a ser una acción por turno (`cerrar_ronda_si_termino`) |
| Un control colgado se corta a los 10 minutos; ningún error mata la tarea | `scheduler.py` (`_correr`, `scheduler_loop`) |
| Si a pesar de todo se para, avisa el monitor que ya existe | latido en `scheduler_signal.py`; `/health/db` contesta 503 con `"scheduler":"stopped"` |
| La versión anterior arranca con la base migrada y lee lo que la nueva guardó | `scripts/migrar.py`, `Dockerfile`, tipos de aviso y motivos desconocidos ([ADR-0052](../adr/ADR-0052-volver-atras-con-la-base-migrada.md)) |
| Una migración que quita o renombra algo no pasa las pruebas | `tests/test_cadena_migraciones.py` |
| Si a la base le falta algo que la app usa, la app no arranca y queda la versión que estaba | `scripts/migrar.py` (`lo_que_falta`) |
| Las pruebas del servidor corren contra Postgres en GitHub, y contra las dos en la sesión | `tests/conftest.py`, `ci.yml` |

## Por qué así

- **El techo del reintento es media hora** y no 5 minutos para siempre: cada
  pasada despierta la base, y dejarla prendida todo el día agotó el cupo de Neon
  el 2026-08-26. Media hora es la frecuencia con la que ya la despierta el
  monitor.
- **El aviso va por `/health/db` y no por `/health`:** `/health` lo mira Render,
  que reiniciaría solo el servicio.
- **En GitHub, Postgres en lugar de SQLite y no los dos:** los minutos son un
  cupo compartido. Lo que corre en producción es Postgres.
- Este cambio va solo y **antes** que el que suma datos a la base: recién con él
  publicado hay una versión a la que se puede volver.

## Lo que encontró la revisión

- Los fallos se contaban por turno. Un turno con dos controles, uno roto y otro
  sano, volvía a cero en cada pasada: 5 minutos para siempre. Ahora se cuentan
  por acción y turno.
- Dejar pasar una migración desconocida tapaba otro caso: el «Revert» de un PR
  borra su migración, y las siguientes no se habrían aplicado nunca, sin aviso.
  De ahí sale el control de lo que le falta a la base, y la regla de no borrar el
  archivo de una migración ya aplicada
  ([INCIDENTES.md](../reference/INCIDENTES.md) §3).

## Queda abierto

- La tanda 1b (turnos que quedan trabados), que se apoya en ésta.
- La primera vuelta atrás real en Render no se ensayó: se probó el arranque
  completo del contenedor contra una base en una migración futura.
