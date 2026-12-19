# Gemini: modelo con cupo gratis real, reserva y tope por persona

**Pedido:** Julieta (la admin): que el asistente ande usando sólo el cupo gratis, que lo
pueda usar todo el mundo, y con límites de mensajes y seguridad para que nadie consuma todo
el cupo.

**Qué cambió:** en AI Studio (2026-12-19) el nivel gratuito de la cuenta lista
`gemini-3.5-flash-lite` (15 pedidos/min, 250K tokens/min, 500/día), `gemini-3.6-flash` y
`gemini-3-flash` (5/min, 250K, 20/día cada uno); `gemini-3.5-flash`, el default anterior, no
figuraba. En Render `GEMINI_MODEL` no existe, así que producción corría el default del código.
- `backend/app/core/config.py`: default `gemini_model = "gemini-3.5-flash-lite"`, nuevo
  `gemini_fallback_models = "gemini-3.6-flash,gemini-3-flash"` (`GEMINI_FALLBACK_MODELS`), topes por
  función 200/100/120/30 (suman 450 contra 500), nuevo `assistant_daily_limit_per_account = 20`.
- `backend/app/core/gemini.py`: cadena de modelos en `_call_gemini` (principal y reserva). Un
  429 por cupo del día o un 404 pasa al siguiente sin gastar reintentos; la marca de «agotado»
  vive en memoria. `_gemini_url(model)`. El texto del ticket de soporte se corta a los últimos
  6.000 caracteres.
- `backend/app/core/rate_limit.py`: `RateLimiter(exceeded_message=...)` para un 429 con texto fijo.
- `backend/app/modules/assistant/api/routes.py`: 20 consultas por día por cuenta en cada
  asistente, configurable, con «Llegaste al máximo de consultas por día. Probá más tarde.»
- `quota_watch.py` (pantalla «Servicios» y avisos): la fila de Gemini dice el modelo principal y la reserva.
- Docs: `render.yaml`, ADR-0030, `PENDIENTE_OPERATIVO.md`, `INCIDENTES.md`, `DEPLOY.md`, `MAPA_DEL_CODIGO.md`.
- Tests: `backend/tests/test_gemini_cadena_modelos.py` (nuevo) y `test_gemini_cuota_diaria.py`.

**Por qué así:** el cupo gratis es por modelo, así que la reserva suma cupo, pero 20/día no
sostiene el uso normal: sirve para un mal día. Para distinguir cupo diario de ráfaga se mira el
cuerpo del 429 de Google (la cuota nombrada `PerDay`): diario pasa a la reserva y se marca hasta
la medianoche del Pacífico (cuando Google reinicia); ráfaga (el principal admite 15/min) se
reintenta en el mismo modelo y, si no cede, se responde «probá en un rato» sin tocar la reserva
ni dejar marca (arreglo de la revisión: la primera versión pasaba a la reserva con una marca corta). Así un pico de un minuto no gasta los 20 de la reserva ni deja al principal
apagado todo el día. Los ids de reserva vienen confirmados por la admin; si Google cambia uno, el
404 lo saltea y queda en el log. Se descartó un contador de cupo por modelo: la marca por
respuesta de Google es más simple y no se desfasa.

**Queda abierto:** el contador diario y la marca de agotado viven en memoria (se pierden al
reiniciar el backend; con una sola instancia alcanza). No se corrió `eval_asistente.py` con el
modelo nuevo: gasta cupo y necesita el permiso de la admin; conviene medir que Flash Lite
interprete igual de bien que el modelo anterior.

## Medición y ajuste (misma tarde; pedido: Julieta)

Tres corridas de «Medir el asistente» (40 casos, `gemini-3.5-flash-lite`), cada una con su «sí»:

1. 36 enteros (121 de 128 campos). Falla grave: «el jueves» salió miércoles.
2. Con calendario de 14 días y reglas de fin y pago en las instrucciones: 35 (117). El día siguió mal; más instrucciones no alcanzan.
3. Con el día calculado en el servidor (`dia_dicho` → `gemini_horarios.dia_de_referencia`): 37 (124). El día sale bien.

Las fallas que quedan varían entre corridas y dejan campos sin tomar (fin, pago, fecha de «ver postulantes»), que el asistente vuelve a preguntar. La revisión volvió conservadora la corrección: no pisa una fecha futura con el mismo nombre de día, ni la madrugada siguiente, ni cuando el modelo se contradice, y deja una nota («Entendí el jueves 24/12»). Esos arreglos quedaron cubiertos por pruebas propias y no se midieron con una cuarta corrida.
