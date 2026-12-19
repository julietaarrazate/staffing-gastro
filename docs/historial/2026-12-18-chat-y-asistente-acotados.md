# El chat de un turno y el asistente de IA se acotan a lo que son

**Pedido:** de quien lleva la revisión previa a la beta el 2026-12-18 (la sesión no dijo si
Abril o Julieta; completar): que el chat entre comercio y persona sirva sólo para coordinar el
turno y no para meter nada malintencionado, y que el asistente de IA diga que no puede
responder lo que no tenga que ver con Oído (ni nada de cómo está hecho por dentro).

**Qué cambió, en el chat** (`backend/app/modules/chat/domain/content_policy.py`, aplicado en
`ChatService.send_message`):

- **Mensajes de hasta 500 caracteres** (antes 2000).
- **Sin links**, nunca (tampoco los escritos con espacios, corchetes o palabras para
  esquivar el filtro).
- **Teléfonos, mails y usuarios de redes**, sólo desde que el turno está *confirmado* por la
  persona (mientras está «asignado», no). Montos, horarios, fechas y direcciones no cuentan.
- **Una lista corta de contenido que no va** (insultos graves y amenazas, sexual explícito,
  pedidos de plata por adelantado o de datos bancarios y códigos). Preferimos precisión a
  cobertura: no es exhaustiva, para lo demás está «Reportar».
- Un mensaje bloqueado **no se guarda**, responde 422 con un motivo y un texto claro, y no
  borra lo que la persona escribió. Se deja un log con el motivo y el turno, sin el texto ni
  el autor. Aviso fijo arriba del chat: «Este chat es para coordinar el turno…».
- El mensaje sólo entra por HTTP; el socket del chat es de empuje (no recibe mensajes), así
  que la regla vale igual para todo lo que se guarda.

**Qué cambió, en el asistente** (`app/core/gemini.py`, `assistant/api/routes.py`):

- Todo lo que no es una acción prevista de Oído se clasifica `fuera_de_tema` y se contesta
  con un **texto fijo del servidor**, sin efectos; el modelo no redacta nada que se muestre.
- El pedido viaja como dato delimitado; el prompt no contiene nada interno que repetir.
- Los campos de texto libre que devuelve el modelo (código de vestimenta, zona, nombre) se
  acotan en largo y sin links ni contactos; montos y fechas se validan.
- Un pedido vacío, sólo símbolos o demasiado largo se contesta sin llamar a Gemini.

**Por qué así:** todo gratis y sin IA para moderar el chat (cupo, ADR-0030); reglas en el
dominio para que valgan por cualquier entrada.

**Queda afuera:** la pausa automática de quien recibe reportes. Un reporte de hoy es un ticket
de Soporte atado a un turno, no a una persona ni al chat; ligarlo requiere un campo nuevo y
una migración. Mientras tanto la admin puede suspender la cuenta.

Pruebas: `backend/tests/test_chat_acotado.py`, `backend/tests/test_assistant_alcance.py` y un
caso nuevo en `frontend/e2e/chats-suave.spec.ts`.
