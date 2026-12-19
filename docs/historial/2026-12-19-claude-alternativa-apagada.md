# Claude preparado como alternativa a Gemini, apagado (ADR-0045)

**Pedido:** Julieta. Dejar Claude listo y apagado por si Gemini deja de
servir; Gemini sigue siendo el proveedor. No correr el juego de 40 casos sin
su «sí».

**Qué cambió:** hay un interruptor, `AI_PROVIDER` (por defecto `gemini`). Con
`claude`, los cuatro usos de IA mandan el mismo pedido a la API de Anthropic,
con los mismos topes diarios, la misma validación y los mismos mensajes de
error. En producción no cambia nada: el interruptor queda en `gemini` y no
hay clave de Anthropic cargada.

- `backend/app/core/claude_alt.py` (nuevo): traduce el pedido de
  `generateContent` (sistema, texto, esquema) a `messages.create` con salida
  estructurada; traduce los errores del SDK.
- `backend/app/core/gemini.py`: `ia_configurada()` reemplaza los cuatro
  chequeos de la clave; `_call_gemini` deriva a Claude después de reservar el
  tope diario.
- `backend/app/core/config.py`: `ai_provider`, `anthropic_api_key`,
  `anthropic_model`, `anthropic_effort`. Los dos últimos no se llaman
  `claude_*` porque `CLAUDE_EFFORT` ya existe en el entorno de las sesiones de
  trabajo y pisaba el valor.
- `backend/scripts/eval_asistente.py`: dice contra qué proveedor corre y qué
  clave falta.
- `backend/requirements.txt`: `anthropic`.

**Pruebas:** `tests/test_claude_alternativa.py` (apagado por defecto; con
Gemini no se toca a Claude aunque haya clave; pedido traducido; esquema;
declinada, cortada, caída y error de configuración; el tope diario frena).
No se llamó a la API real ni se corrió el juego de casos.

**Lo que encontró la revisión:** nada que frene el merge. Se sacó el
reintento automático del SDK (cada reintento era una llamada paga más por
reserva del tope), se sumaron `x-api-key` y `anthropic_api_key` a las claves
que se tapan antes de mandar algo a Sentry, y quedó anotado en el ADR que el
esquema del asistente del comercio puede exceder los límites de la salida
estructurada de Anthropic.

**Pendiente de Julieta, sólo si algún día se prende:** el «sí», tope de gasto
en la consola de Anthropic, las dos variables en Render y la corrida del
juego de casos (pasos en `docs/reference/PENDIENTE_OPERATIVO.md`).
