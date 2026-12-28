# Métricas: los pedidos para ya se cuentan todos, también los que nadie tomó (#986)

**Pedido:** Abril (2026-12-28), al aprobar las recomendaciones del repaso de la lógica del motor
(«si me recomendás eso, sí»). Es LOG3 de la lista privada. No cambia ninguna regla del producto:
cambia cómo se mide la promesa de cubrir un turno en minutos.

**Qué pasaba:** «Cubierto en menos de 10 min» se sacaba **sólo sobre los turnos cubiertos** y
juntaba los pedidos para ya con los publicados para la semana siguiente. Un pedido urgente que
nadie tomó no bajaba el número, y un turno para dentro de tres días cubierto en dos minutos lo
subía. El «aviso corto» que ya existía (24 horas) también miraba sólo los cubiertos.

**Qué cambió:**

- **Servidor** (`shift/infrastructure/repositories.py`, `count_window_stats`; `ShiftPeriodStats`):
  de los turnos publicados a 6 horas o menos de su inicio (la ventana del carril urgente,
  `VENTANA_URGENTE`), cuántos se publicaron, cuántos quedaron confirmados dentro de 10, 30 y 60
  minutos (cada uno incluye al anterior) y cuántos llegaron a su hora sin que nadie confirmara. El
  porcentaje (`urgent_covered_in_10_pct`) es sobre **todos** los pedidos. Sale por período
  (`GET /admin/period-metrics`) y por semana (`GET /admin/weekly-metrics`), en la misma consulta.
- **Métricas** (`/admin/metricas`): una tarjeta «Pedidos para ya, confirmados en 10 min» con el
  porcentaje, el período anterior y el detalle «1 de 5 · en 30 min: 2 · en 60 min: 3 · sin
  cubrir: 1». Sin pedidos en el período dice eso y no inventa un porcentaje. La fila pasa de tres
  tarjetas a cuatro.
- **Planilla por semana** (CSV): siete columnas nuevas después de las de aviso corto.

**El pedido que el comercio canceló antes de que nadie confirmara** va aparte («cancelados por el
comercio: N», `urgent_withdrawn`) y no entra en el «de N» ni en el porcentaje: no se guarda cuándo
se canceló, así que no se distingue una corrección al minuto de un «nadie venía». Se muestra para
que no quede escondido. (Lo encontró el revisor: contaba como «sin cubrir».)

**Qué no entra en «pedido para ya»:** el turno publicado con días que quedó urgente después por no
cubrirse (su reloj «desde que se publicó» mediría otra cosa) y el que el comercio marcó urgente
para más adelante. Los números de antes quedan como estaban, para poder comparar.

**Pruebas (fallan con el código de antes):**

- `backend/tests/test_medicion_beta.py`: cinco pedidos para ya (4, 25, 50 y 180 minutos, y uno que
  nadie tomó) más uno programado y uno cancelado por el comercio dan 1 de 5 = 20 %, no 40 %, con
  el cancelado contado aparte; un pedido que todavía no empezó no
  cuenta como sin cubrir; sin pedidos no hay porcentaje. Corridas también contra Postgres.
- `backend/tests/test_metricas_semanales.py`: la serie por semana trae los campos.
- `frontend/lib/metricas-semanales.test.ts`: el detalle de la tarjeta y las columnas del CSV.
- `frontend/e2e/admin-en-vivo.spec.ts`: la tarjeta en 7 y en 30 días.
