# La compu en tarjetas: estado al cerrar la tanda del 2026-12-01

**Pedido:** Julieta, 2026-12-04: dejar el estado escrito para seguir la migración a tarjetas
(ADR-0033) en una conversación nueva.

**Qué cambió:**

- `docs/STATUS.md`, en «Qué sigue»: un renglón nuevo con lo hecho (Panel #778, Publicar turno y
  evento #779, Candidatos #780), lo que sigue en orden (Mi plan → Mi comercio → Favoritos → Buscar
  del comercio; después quien trabaja y la admin) y cómo se hace cada pantalla. El punto «Panel del
  comercio vacío, en la compu» queda tachado: lo resolvieron #777 y #778.
- `docs/reference/SESION_CLOUD.md`: dos recetas que costaron tiempo en esta tanda: cómo empujar a la
  rama de la sesión después de un merge con squash sin force-push, y el `webServer` del config
  temporal de Playwright (`url` o `port`, no los dos).

**Por qué así:** la conversación de la tanda ya era muy larga (cada paso relee todo el contexto);
la sesión nueva arranca de `STATUS.md` y del ADR, no de la conversación.

**Queda abierto:** las pantallas que faltan, en el orden de `STATUS.md`. Anotado sin tocar: en la
ficha de Candidatos las estrellas de las reseñas son ámbar y conviven con «Elegir a <nombre>».
