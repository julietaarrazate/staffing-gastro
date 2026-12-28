# El asistente: la conversación no se graba, y una respuesta rara de la IA ya no da error (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Son el IA2 y parte del IA11 de la lista privada (repaso de los asistentes de IA, del 28/12).

**Qué pasaba:**

- El chat de un turno y las consultas a soporte están marcados para que no queden en las
  grabaciones de uso ni en lo que se mide. La conversación con el asistente no lo estaba: lo que
  la persona le pedía y lo que el asistente contestaba quedaban como texto a la vista. Un pedido
  como «¿Juan Pérez está verificado?» y su respuesta nombran a una persona.
- Si la IA devolvía un número, un «sí/no» o un objeto donde el asistente espera una lista (los
  puestos que busca quien trabaja, los puestos de un evento, lo que completó del historial del
  comercio), el pedido terminaba en un error del servidor en vez de un mensaje claro. Con un
  objeto en los puestos no fallaba y lo leía mal.
- En la búsqueda de quien trabaja, un «sí» en el lugar del radio valía 1 km, y un número
  disparatado llegaba a la pantalla tal cual («a menos de 1e+300 km»).

**Qué cambió:**

- `frontend/app/assistant/page.tsx`: la pregunta y la respuesta llevan `ph-no-capture`, la misma
  marca del chat y de soporte. El botón de la respuesta («Ver en el panel») se sigue midiendo: su
  texto es fijo.
- Lo que se va dictando por voz, que se muestra mientras la persona habla, lleva la misma marca en
  el asistente y en «Publicar turno» (`frontend/app/shifts/new/page.tsx`). Lo encontró quien revisó
  el cambio: era el mismo texto, a la vista un momento antes.
- `backend/app/core/gemini.py`: `_lista()` lee como «no mandó nada» cualquier cosa que no sea una
  lista, y se usa en `del_historial`, `event_positions` y `positions`; los puestos además tienen
  que ser texto. `_radio_km()` acepta sólo un número mayor que 0 y de hasta 500 km; lo demás se
  ignora y la búsqueda usa el radio de siempre.
- `docs/adr/ADR-0044-posthog-medicion-y-grabacion.md`: la lista de lo que no se graba suma la
  conversación con el asistente.

**Pruebas:** `frontend/e2e/asistente-no-se-graba.spec.ts` (comercio y trabajador; falla con el
código de antes), una afirmación nueva sobre el dictado en `asistente-dictado.spec.ts` y en
`shift-ai-parse.spec.ts` y cuatro pruebas nuevas en `backend/tests/test_assistant.py` (15 casos; 8 fallaban
antes). Las pruebas del asistente del servidor: 176 pasan. En pantalla, los seis archivos del
asistente y el de tarjetas de uso pasan.

**Queda para después** (anotado en la lista privada, IA1 a IA11): qué se manda a la IA desde
soporte y decirlo en `/privacidad`, el texto cuando se agota el tope del día, el plazo máximo de
espera y los topes en memoria.
