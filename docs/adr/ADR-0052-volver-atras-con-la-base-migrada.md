# ADR-0052 — Volver a una versión anterior tiene que poder, también con la base migrada

**Estado:** aceptado · **Fecha:** 2026-12-23 · **Pedido:** Julieta, primera
tanda de la auditoría previa a la beta (puntos 5 y 14).

## Contexto

Render vuelve atrás con «Rollback»: levanta la imagen de un deploy anterior tal
como era, con su comando de arranque. El nuestro empezaba con
`alembic upgrade head`. Si el deploy malo había migrado la base, la imagen
anterior no encontraba esa migración entre las suyas y cortaba («Can't locate
revision identified by …»): la app no arrancaba. O sea que volver atrás andaba
siempre, menos en el caso en que más se necesita.

Quedaba el restore de Neon, que pierde lo que la gente cargó después de ese
punto. Con turnos reales en curso eso no es una salida.

## Decisión

1. **El arranque no exige la última migración.** `backend/scripts/migrar.py`
   reemplaza a `alembic upgrade head` en el `CMD`. Migra igual que siempre,
   pero si la base está en una migración que esta versión no conoce, no toca
   nada, lo avisa en el log y deja arrancar. Una migración que **falla** sigue
   frenando el arranque: Render deja andando la versión que ya estaba.
   También lo frena una base a la que **le falta** una tabla o una columna de las
   que esta versión usa. Es la contracara de dejar pasar una migración
   desconocida: el «Revert» de un PR borra el archivo de su migración, y sin este
   control las migraciones siguientes no se aplicarían nunca y la app arrancaría
   rota sin avisar.
2. **Las migraciones sólo suman.** Es lo que hace cierto el punto 1: la versión
   anterior anda con la base nueva porque no le falta nada de lo que usa. Una
   columna nueva es opcional o trae un valor por defecto en la base; quitar o
   renombrar va en un deploy posterior al que deja de usarla. La regla completa
   está en [DATABASE.md](../reference/DATABASE.md) y la cuida
   `tests/test_cadena_migraciones.py`, que corre cada migración desde la 0062
   contra una base de mentira y mira qué pide.
3. **Lo que la versión nueva alcanzó a guardar se tiene que poder leer.** Los
   avisos y los motivos de postulación con un valor que esta versión no conoce
   se leen como `OTHER` y `OTRO`. Antes, un solo aviso así dejaba a la persona
   sin su lista entera.

## Por qué así

- **Deshacer la migración (`downgrade`) al volver:** se descartó. La imagen
  anterior no tiene ese archivo, y hacerlo a mano borra columnas con datos en el
  peor momento.
- **Migrar fuera del arranque** (el paso previo al deploy de Render): no
  resuelve nada, porque al volver atrás Render usa también el de la versión
  anterior ([su documentación](https://render.com/docs/rollbacks)).
- **No arrancar y avisar:** es lo que había.

## Consecuencias

- Se puede volver a cualquier versión **desde ésta en adelante**. A una de
  antes, sólo mientras no haya una migración posterior a la 0080: por eso este
  cambio se publica solo, antes que el próximo que toque la base.
- Una migración que quita algo necesita dos deploys. Es más lento a propósito.
- El archivo de una migración ya aplicada no se borra nunca, tampoco al revertir
  el PR que la trajo.
- Render apaga el despliegue automático al volver atrás: hay que prenderlo de
  nuevo a mano ([INCIDENTES.md](../reference/INCIDENTES.md) §3).
