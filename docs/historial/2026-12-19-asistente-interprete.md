# El asistente como intérprete: horarios, supuestos, eventos, repetir (backend)

**Pedido:** la sesión no dijo si Abril o Julieta; completar. Que el asistente sea «un
intérprete»: la gente se expresa mal o incompleto y el asistente tiene que entender qué quiere
para publicar un turno, completar todo solo y dejar un chequeo previo para confirmar («si pido
un turno a las 6 de la tarde y no digo 18, tiene que interpretar 18»; «para tal evento, tantos
mozos, tantos bartenders»; «repetir algún turno que ya hice»). Del lado del trabajador, sólo lo
del turno («estoy libre el sábado», «estoy en Chacarita, qué hay cerca»).

**Qué cambió:** esta tanda es sólo el backend; la pantalla del chequeo previo va en otra.

- **Horarios que se entienden.** El pedido viaja con la hora actual de Argentina, no sólo la
  fecha, y la regla: una hora dicha sin «tarde/noche/hs» es la próxima razonable («a las 6»
  dicho a las 10:00 = 18:00 de hoy) y un turno nunca queda en el pasado. Además hay una red en
  código que no depende del modelo (`backend/app/core/gemini_horarios.py`,
  `resolver_horario`): inicio en el pasado sin día dicho → +12 h si queda en el futuro ese día,
  si no la próxima vez que se dé esa hora; fin calculado en código cuando el pedido da inicio y
  duración; fin antes del inicio → cruza la medianoche. Si el pedido dijo «hoy» o una fecha y
  ya pasó, no se mueve: se avisa.
- **Supuestos visibles.** `POST /shifts/parse-text` y `POST /assistant/query` devuelven
  `assumptions`: frases cortas armadas en código («Entendí 18:00 (dijiste "a las 6")»,
  «Calculé el fin: 01:00 del día siguiente (6 horas)», «Lo tomé como urgente porque es para
  hoy», «Completé el pago con lo que solés pagar»). El modelo sólo aporta pistas con forma fija
  (`hora_inicio_dicha`, `hora_inferida`, `fecha_dicha`, `fin_calculado`, `duracion_horas`,
  `del_historial`); ninguna frase la redacta él. El asistente ahora también devuelve `missing`.
- **Eventos.** Cada rol de `crear_evento` trae su `start_at`, `end_at`, `pay_amount`, `missing`
  y `assumptions`: los del evento si el pedido los dio una sola vez, o los propios si un rol
  tiene otro pago u horario. Cantidades disparatadas (más de 50 por rol) se descartan.
- **Repetir un turno.** Intent nuevo `repetir_turno`. El modelo sólo saca la referencia (puesto,
  fecha aproximada del original, fecha y hora nuevas); elegir el turno entre los del propio
  comercio y armar el borrador es código (`assistant/application/repetir.py`,
  `AssistantService.draft_repeat_shift`). Vuelve un borrador con los mismos datos y la fecha
  nueva (misma hora y duración; sin fecha nueva, el próximo mismo día de la semana) y
  `repeated_from_shift_id`. No crea ni publica nada. Sin coincidencias, texto fijo. Con varios
  candidatos, el más reciente, y lo dice.
- **Trabajador.** «Estoy libre el sábado, qué hay» ya es una búsqueda (antes, sin puesto ni
  zona, contestaba «no entendí»): el modelo dice qué día se nombró y el servidor calcula la
  fecha (`date`, con `date_filter` «fecha»). «Estoy en / ando por Chacarita» va como
  `zone_name`. No cambia la privacidad de ubicación: sólo viaja el nombre del barrio que la
  persona escribió, y el teléfono lo resuelve con su tabla.
- **Llamada a Gemini más firme** (`backend/app/core/gemini.py`): `temperature` 0,1 en las
  cuatro funciones; una respuesta cortada por el tope de salida (`finishReason: MAX_TOKENS`) se
  reintenta una vez y después es `GeminiTruncatedError` (ya no se confunde con un JSON roto);
  una respuesta bloqueada o vacía es `GeminiBlockedError` y las rutas contestan «No pude
  interpretar ese pedido. Probá decirlo de otra forma.» (200 con ese mensaje en los dos
  asistentes, 422 en `parse-text`), no un 5xx. El cupo diario y los limitadores no cambiaron:
  el reintento no cuenta, igual que los que ya había.
- **Juego de pedidos para medir.** `backend/scripts/eval_asistente.py` corre
  `backend/scripts/eval_asistente_casos.json` (40 pedidos mal expresados, con lo esperado por
  campo) contra Gemini real e imprime aciertos por caso y el total. Gasta cupo: no corre en
  pytest ni en CI, tiene tope de casos por corrida y pausa entre llamadas. **No se ejecutó
  todavía** (la sesión no tenía clave).

Pruebas: `backend/tests/test_asistente_interprete.py` y `test_eval_asistente_casos.py` (Gemini
simulado). Tipos nuevos, opcionales, en `frontend/lib/types.ts`; ninguna pantalla cambió.

**Por qué así:**

- La corrección de horarios va en código y no sólo en el prompt porque un turno en el pasado o
  con el fin antes del inicio es un error que la pantalla no puede dejar pasar, y una regla en
  un prompt no se puede probar.
- Los supuestos salen de pistas con forma fija y no de una explicación del modelo: lo que la
  persona lee antes de confirmar no puede ser texto libre de la IA (misma regla que el alcance
  del 2026-12-18).
- `maxOutputTokens` subió de 1024 a 4096 en vez de acotar el razonamiento del modelo con
  `generationConfig.thinkingConfig`: desde la sesión no se pudo abrir la documentación de
  Google (`ai.google.dev` no estaba permitido en la red) para confirmar el campo y sus valores
  contra `GEMINI_MODEL`, y un campo inventado puede dar 400 en producción.
- `repetir_turno` sin fecha nueva propone el próximo mismo día de la semana, a la vista en
  `assumptions`, en vez de dejar el horario vacío: se perdía justo lo que se quería copiar.
- `repetir_turno` trae `message` con un texto armado por el servidor: la pantalla de hoy, que
  todavía no conoce el intent, lo muestra tal cual en vez de «no entendí».

**Queda abierto:**

- La pantalla del chequeo previo con doble confirmación (mostrar `assumptions` y `missing`,
  tomar el horario y el pago por rol en eventos, abrir el borrador de `repetir_turno`, filtrar
  el feed por `date`).
- Correr `scripts/eval_asistente.py` con la clave real y anotar el resultado. Con eso se
  decide si la temperatura queda en 0,1: se recuerda una recomendación de Google de no bajarla
  en sus modelos más nuevos, que no se pudo verificar desde la sesión. Es una constante
  (`_TEMPERATURE`).
- Confirmar `thinkingConfig` para el modelo configurado y, si corresponde, acotar el
  razonamiento y volver a bajar el tope de salida.

## Ajustes de la revisión y la pantalla (misma fecha)

**Pedido:** el mismo de arriba (falta anotar si Abril o Julieta): que el asistente cargue todos
los pasos solo y deje un chequeo previo, con doble confirmación. Más lo que marcó quien revisó el
backend.

**Ajustes de la revisión (backend):**

- **La hora sólo se corrige si el modelo dijo que era ambigua.** Antes, sin la pista
  (`hora_inferida` omitida), una hora explícita ya pasada se corría 12 horas: «a las 6 de la
  mañana» dicho a las 10 salía 18:00. Ahora sin pista la hora no se toca; si quedó en el pasado,
  queda como vino con «Ese horario ya pasó: revisá el día o la hora». Los roles de un evento con
  horario propio declaran su propia pista (`hora_inicio_dicha`, `hora_inferida` dentro del rol).
- **Hora ambigua sin día dicho: la decide el código, no el día que eligió el modelo.** Con la
  hora de reloj y la hora actual: lecturas posibles, la de la tarde/noche siempre y la de la
  mañana sólo desde las 7; se toma la próxima que todavía no pasó, hoy o mañana. «A las 6» a las
  10:00 y a las 15:00 es hoy 18:00; a las 22:00, mañana 18:00; «a las 9» a las 10:00, hoy 21:00.
  Siempre queda en `assumptions` («Entendí 18:00 (dijiste "a las 6")», «No dijiste el día: lo
  tomé para hoy»). Si el pedido dijo «hoy», la próxima de hoy (y si no queda, se avisa); si
  nombró otro día, ese día no se mueve y sólo una lectura antes de las 7 pasa a la tarde.
- **Fechas del modelo acotadas a [ayer, hoy + 366 días]** (`fecha_en_rango`): fuera de eso el
  campo se descarta y pasa a `missing`. Antes `9999-12-31` daba 500 en `resolver_horario` y en
  `repetir_turno`.
- **`repetir_turno` no elige un turno cancelado** (los borradores ya quedaban afuera).
- **`remaining_today`** en `/assistant/query` y `/assistant/worker-query`, y `GET
  /assistant/quota` y `/assistant/worker-quota`: leen el limitador diario por cuenta
  (`RateLimiter.remaining`) sin sumar. Los topes no cambiaron.
- **`POST /shifts/events` acepta horario propio por rol** (`start_at`/`end_at`, los dos o
  ninguno) y valida todos los horarios antes de crear el primer puesto.

**La pantalla:**

- **Chequeo previo** (`components/PreChequeoAsistente.tsx`): cada dato con «Editar», «Lo que
  supuse» y «Falta completar». En «Publicar turno» es el último paso; el asistente general cae
  siempre ahí, aunque falte algo (antes frenaba en el primer paso sin resolver). «Editar» lleva
  al paso y el botón pasa a «Volver al chequeo». En «Publicar para un evento» se ve primero el
  chequeo y «Editar» abre el formulario.
- **Doble confirmación:** «Está todo bien» (apagado mientras falte algo; se desmarca si cambia
  un dato) habilita «Publicar», y publicar abre un diálogo con el resumen en una línea y «Sí,
  publicar». En el turno, el chequeo va en el borrador de la pestaña: una recarga no lo saltea.
- **Eventos:** cada rol toma su horario y su pago cuando vienen; si no, los del evento.
- **`repetir_turno`** abre el mismo borrador con el aviso de qué turno se copió.
- **Trabajador:** el día pedido viaja como `/feed?date=AAAA-MM-DD` y el Inicio filtra por esa
  fecha.
- **«Te quedan N consultas hoy»** bajo el campo de los dos asistentes; en cero se apaga.

**Por qué así:**

- Lo que falta se calcula en la pantalla con lo cargado en el momento, no con la lista que mandó
  el servidor: se va apagando al completar y no puede quedar desactualizada.
- Sin pista del día (`fecha_dicha` omitida) y con un día futuro elegido por el modelo, ese día
  se respeta: podría ser «el martes a las 6», y mudarlo a hoy sería peor que confiar en el
  modelo. Con `fecha_dicha: "ninguna"` el día siempre lo decide el código.
- El filtro por fecha del trabajador va en el teléfono, sobre lo que el Inicio ya cargó (lo
  cercano a su zona): `GET /shifts/feed` no filtra por día y no se tocó.
- «Cómo llegar» no se agregó: la ficha del turno ya lo tiene, con `rel="noopener noreferrer"`,
  donde hoy se muestra la dirección (`ShiftDetail`).

**Queda abierto:**

- Un pedido con puestos pero sin zona («turnos de mozo el sábado») llega al Inicio sin filtrar
  por puesto: `useAssistantSearch` pide puesto y zona juntos. Es de antes; el día sí se filtra.
- El evento cargado por el asistente no sobrevive a una recarga (el formulario de evento no
  guarda borrador): se pierde el evento entero, no sólo el chequeo.
- Lo de arriba sigue: correr `scripts/eval_asistente.py` con la clave real, `thinkingConfig`.

## Ajuste de la revisión: la otra lectura de una hora ambigua

Decisión de producto: con una hora ambigua («mañana a las 6», «el sábado a las 5») se mantiene la
tarde como lectura por defecto (los turnos gastronómicos son mayormente de tarde/noche), pero el
asistente ahora ofrece la otra lectura a la vista: además de «Entendí 18:00 (dijiste "a las 6")»
agrega «Si es a las 06:00 de la mañana, cambialo» (o «Si es a las 21:00, cambialo» si la lectura
elegida fue la de la mañana). Vale con y sin día dicho. Una hora dicha con claridad («6 de la
mañana», «06:00», «18 hs») no se toca y no lleva esa nota. Pruebas en
`backend/tests/test_asistente_interprete.py`.
