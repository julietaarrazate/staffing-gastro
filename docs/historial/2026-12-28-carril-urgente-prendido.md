# Carril urgente («Puedo ir ya») prendido en producción

**Pedido:** Abril (2026-12-28). Se le preguntó aparte, después de publicar el orden nuevo de los
postulantes de un turno urgente (#986, [ADR-0060](../adr/ADR-0060-orden-del-urgente-y-persona-nueva.md)),
y contestó «Perfecto. Entonces sí». Es la decisión C38 de la lista privada (LOG2).

**Qué cambió:** en Render, servicio `staffya-backend`, `URGENTE_DIRECTO=true` (13:18 UTC). No hay
cambio de código: el carril estaba construido y probado desde el PR `#766` (2026-11-27,
[ADR-0034](../adr/ADR-0034-carril-urgente.md)) y los Términos lo dicen desde la versión legal
`2026-11-28-1`.

**Qué ve cada persona desde ahora**, sólo en turnos que empiezan en menos de 6 horas:

- Quien trabaja: el botón dice «Puedo ir ya» y pregunta antes («¿Podés ir a este turno?»).
- El comercio: quien se ofreció lleva «Puede ir ya» y su botón es «Aceptar». Si acepta, el turno
  queda confirmado en el momento; la persona no confirma de nuevo.
- En los demás turnos nada cambia: «Postularme», elegir y confirmar, como siempre.

**Por qué recién ahora:** con el carril prendido, quien el comercio acepta queda confirmado sin otro
paso, así que importa a quién ve primero. Desde el #986 van primero la gente que el local conoce
y quien nunca faltó.

**Cómo se comprobó:** el despliegue de Render terminó bien (`live`, 13:19 UTC); la web y
`/health` contestan 200. Las pruebas del carril corrieron el mismo día con el código que está en
producción: `backend/tests/test_urgente_directo.py` dentro de la suite del servidor y
`frontend/e2e/carril-urgente.spec.ts` dentro de la E2E completa del #986 (2534 pasaron). **No se
probó con un turno real en producción**: queda para la primera prueba de Abril o Julieta.

**Cómo se apaga:** `URGENTE_DIRECTO=false` en Render (receta en
[`DEPLOY.md`](../reference/DEPLOY.md), «interruptor `URGENTE_DIRECTO`»). Si se apaga y se vuelve a
prender en menos de un día, antes hay que limpiar las marcas, como dice esa receta.
