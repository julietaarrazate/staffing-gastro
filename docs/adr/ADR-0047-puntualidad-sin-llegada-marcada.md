# ADR-0047 — Puntualidad: sin llegada marcada no cuenta, la palabra del comercio sobre la llegada cuenta, y el porcentaje con 3 turnos

**Estado:** aceptado e implementado · **Fecha:** 2026-12-20 · **Pedido:**
Julieta · **Modifica** la regla de puntualidad de
[ADR-0008](./ADR-0008-asistencia-simplificada-y-no-show-automatico.md)
(actualización 2026-11-26, «puntualidad real») y de
[`REPUTATION.md`](../reference/REPUTATION.md).

## Contexto

Hasta hoy la puntualidad (`WorkerProfile.punctuality_rate`) era un promedio
móvil que se pisaba en cada turno cerrado, y un turno sin llegada marcada
contaba como **tarde** (`arrived_on_time(None, …) = False`). En la recorrida
previa a la beta apareció un «puntualidad 0 %» con un solo turno hecho: un 0 %
con una muestra se lee como «siempre llega tarde» y es injusto. Además el
porcentaje se mostraba desde el primer turno.

Hoy la máquina de estados no deja cerrar un turno sin llegada (para cerrar hay
que pasar por la llegada y la salida), así que un turno cerrado sin llegada es
de datos viejos o de un camino futuro. Por eso la pregunta al comercio no se
limita a ese caso: en el flujo real lo que pasa es que la persona marca la
llegada tarde (se olvidó, no tenía señal, la marcó al irse) y el comercio sabe
que llegó bien. Ajuste del 2026-12-20, en la revisión del PR (decidido por
quien coordinaba, en el espíritu del pedido de Julieta: «la palabra del
comercio sobre la llegada cuenta»).

## Decisión

1. **Un turno sin llegada marcada no cuenta** para la puntualidad, ni a favor
   ni en contra. «Llegada marcada» = la marcó la persona (`check_in_at`) o el
   comercio con «Ya llegó» (`arrival_on_time`).
2. **El comercio puede responder «¿Llegó a horario? Sí / No»** en la misma caja
   de la reseña, al calificar un turno completado (finalizado **o pagado**) en
   dos casos: **no hubo llegada marcada**, o **la persona la marcó tarde**
   (según `punctuality_of`). En el segundo la pregunta dice «Marcó la llegada
   {N} min tarde. ¿Llegó a horario?» (`ShiftResponse.arrival_late_minutes`).
   Si la llegada marcada quedó a horario no se pregunta; si la marcó el
   comercio con «Ya llegó», ya dio su palabra y tampoco. Es opcional: sin
   respuesta, un turno sin llegada no cuenta y uno marcado tarde queda tarde.
   **La respuesta reemplaza al dato de la llegada** para la puntualidad, una
   sola vez, y se guarda en el turno (`shifts.arrival_on_time_at_close`,
   `POST /shifts/{id}/arrival-at-close`; ajeno = 404, ya respondido o sin
   pregunta = 400). Al reemplazo de un turno reofrecido (U080) no se le
   pregunta: su puntualidad no se mide.
3. **El porcentaje se muestra con 3 o más turnos que cuentan.** Antes:
   «Puntualidad: sin datos todavía» (ficha, postulantes, candidatos, perfil
   propio, admin). El backend expone `punctuality_samples` en todas las
   respuestas que ya traían `punctuality_rate`. La regla de pantalla vive en
   `frontend/lib/reputation.tsx` (`hasPunctuality`, `MIN_PUNCTUALITY_SAMPLES`).
4. **La puntualidad es una cuenta exacta, no un promedio que se pisa:**
   `worker_profiles.punctuality_samples` (turnos que cuentan) y
   `punctuality_on_time` (de ésos, a horario); `punctuality_rate` = a horario /
   que cuentan. Cada cierre suma una muestra si el turno cuenta. La respuesta
   posterior del comercio (`record_punctuality`) **no duplica**: si el turno ya
   contaba (llegada marcada tarde) corrige esa misma muestra (resta la vieja y
   suma la nueva); si no contaba, suma una. Las sumas van en la base
   (`UPDATE … SET samples = samples + 1, on_time = on_time + x`), sin leer y
   reescribir, así dos registros a la vez no se pisan. La regla de qué cuenta
   sigue en un solo lugar, `shift/domain/punctuality.py::punctuality_of`.
5. **Para ordenar, menos de 3 turnos que cuentan es neutro.** El orden de
   candidatos y postulantes (`matching/domain/scoring.py::puntualidad_para_ordenar`)
   usa 1 («sin llegadas tarde registradas») cuando hay menos de 3 muestras:
   nadie queda penalizado por tener pocos datos, igual que la pantalla no
   muestra el porcentaje.
6. **Recálculo una vez, en la migración 0078** (`recalcular`, idempotente): se
   recorren los turnos completados (finalizados o pagados) con alguien y se
   aplican las reglas nuevas. Sin
   ningún turno que cuente, `punctuality_rate` queda en 1 si la persona tiene
   turnos hechos (como antes: «sin llegadas tarde registradas», para no
   hundirla al ordenar candidatos) y en 0 si no; la pantalla igual dice «sin
   datos todavía».

## Por qué así

- **Contadores + recálculo una vez** en vez de calcular desde los turnos en
  cada lectura: la puntualidad se lee en matching, postulantes, perfil y admin,
  y calcularla en cada lectura obligaba a cruzar el módulo de trabajadores con
  el de turnos en cuatro lugares. Con contadores exactos el número es
  reconstruible desde los turnos cuando haga falta (la misma función
  `recalcular`) y no se pisa.
- **Columna propia** para la respuesta al cerrar, y no reusar
  `arrival_on_time`: esa dice qué marcó el comercio en el momento de la
  llegada («Ya llegó»); ésta, lo que recordó después. Se distinguen en la
  auditoría y en los datos exportados.
- **Pedido aparte y no dentro de la reseña:** la reseña es del módulo `review`
  y la llegada es del turno; la pantalla manda la respuesta primero y la
  reseña después, y si la reseña falla, el reintento no repite la respuesta.

## Consecuencias

- Una persona con un solo turno ya no muestra «0 %» ni «100 %»: muestra «sin
  datos todavía» hasta tener tres turnos que cuenten.
- El orden de candidatos trata igual a quien tiene 0, 1 o 2 turnos que cuentan
  (vale 1, como antes valía para quien no tenía ninguno). Una persona con 1
  llegada tarde ya no queda por debajo de una sin datos.
- La pregunta sólo se ve mientras la caja de la reseña está abierta: si el
  comercio ya calificó el turno, no se le vuelve a preguntar.
- La migración 0078 rehace la puntualidad de todos una vez; las insignias y el
  nivel no dependen de la puntualidad.
