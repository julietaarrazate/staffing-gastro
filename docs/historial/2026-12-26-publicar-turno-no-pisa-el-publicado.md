# «Publicar turno» no cambia un turno que ya está publicado

**Pedido:** Julieta (2026-12-26), auditoría antes de la beta: el segundo repaso de la fase 1
encontró que «Publicar turno» podía pisar un turno ya publicado. Va en un PR propio, antes de
abrir.

**Qué pasaba:** cuando el plan no alcanza, «Publicar turno» deja el turno como borrador y manda
al Panel, que es donde se publica después. La pestaña seguía recordando ese turno. Al volver a
«Publicar turno» el formulario aparecía con esos datos; si el comercio cargaba otro turno encima
y tocaba «Publicar», lo que cambiaba era el turno **ya publicado** (el servidor lo permite
mientras nadie esté asignado: es «Editar» del Panel), no se creaba ninguno nuevo y la pantalla
contestaba «ya no está en borrador». A quien ya se había postulado le cambiaba el horario del
turno que había aceptado. Se reprodujo con el código de antes: el turno publicado quedó con el
pago del turno nuevo.

**Qué cambió:**

- **Al abrir «Publicar turno»** con un borrador guardado en la pestaña, se mira cómo está ese
  turno en el servidor. Si ya no es un borrador, el asistente arranca vacío y lo dice: «El turno
  que habías empezado ya está publicado. Lo ves en tu Panel.» (o «ya se cerró»).
- **Al tocar «Publicar»** sobre un turno que ya existía antes de ese toque (un intento anterior
  o un borrador retomado), se mira lo mismo antes de mandarle nada:
  - sigue siendo borrador: se pone al día y se publica, como siempre;
  - ya está publicado y es el mismo que se ve en el resumen: muestra «¡Turno publicado!» sin
    mandar nada más. Antes, si el turno se había publicado por otro lado, el asistente quedaba
    trabado en «ya no está en borrador»;
  - ya está publicado y el formulario dice otra cosa: **no lo toca**, avisa («Ese turno ya está
    publicado: no lo cambiamos. Para cambiarlo, editalo en tu Panel. Si es otro turno, tocá
    Publicar de nuevo.») y el toque siguiente crea un turno nuevo, con clave nueva.
- **El Panel y «Editar turno»** sueltan el borrador de la pestaña cuando cambian ese turno
  (publicarlo, cancelarlo, guardarle una edición): ya no es el del asistente.

Lo técnico: `frontend/lib/borrador-turno.ts` (`soltarBorradorTurnoDe`,
`queHacerConElTurnoRetomado` y los dos avisos), `frontend/app/shifts/new/page.tsx`
(`comprobarRetomado` al retomar y la comprobación en `publish`; el asistente se vuelve a montar
con otra `key` para arrancar de cero), `frontend/app/shifts/page.tsx` y
`frontend/app/shifts/[id]/edit/page.tsx`. No cambia el servidor ni la base.

**Por qué así:**

- **No se frena en el servidor.** Editar un turno publicado mientras nadie esté asignado es una
  función del Panel (2026-11-26) con sus reglas (ADR-0056: lo ya publicado sólo mejora). El
  error era del asistente, que usaba esa puerta sin saberlo.
- **Se mira al usar el borrador, no sólo al abrir la pantalla.** El turno puede publicarse en
  otra pestaña con el asistente ya abierto; la comprobación al tocar «Publicar» cubre todos los
  caminos, y la de abrir evita que el formulario aparezca cargado con un turno que ya salió.
- **Con el formulario cambiado avisa en vez de crear otro solo.** No se puede saber si el
  comercio quería corregir el que acaba de publicar (se perdió la respuesta y lo retocó) o
  cargar otro. Crear uno nuevo sin decir nada dejaría dos turnos publicados en el primer caso.
- **Si se perdió la respuesta de publicar**, el reintento ya no repite el pedido: ve que el
  turno está publicado y lo confirma. Sirve también pasada la ventana en la que el servidor
  recuerda el pedido. En ese camino no se cuenta `turno_publicado` en la medición: no se sabe
  si lo publicó este asistente o el Panel, que ya lo contó.

**Lo que encontró la revisión** (otro agente, buscando cómo romperlo). Nada que frenara el
cambio; dos ajustes, hechos:

- El aviso mandaba a «editalo en tu Panel» también cuando el turno ya tenía a alguien
  asignado, y ahí editar no está. Ahora ese caso dice «ya está publicado y tiene a alguien
  asignado».
- La comprobación al abrir contesta tarde si el servidor se está despertando. Si para entonces
  la persona ya estaba cargando otro turno encima, se lo borraba; y si se había ido de la
  pantalla, borraba el borrador igual y avisaba en otra pantalla. Ahora, con algo ya cambiado
  se conserva lo escrito y sólo se suelta el turno; y si se fue, no se toca nada.

Queda sabido, sin arreglar: si el comercio retoma el borrador, carga otro turno encima sin
publicarlo y va al Panel a publicar el primero, lo que había cargado se borra con el resto.

**Cómo se probó:** `frontend/e2e/publicar-una-sola-vez.spec.ts` (ocho casos nuevos, y el de
«se pierde la respuesta de publicar» actualizado), `frontend/e2e/editar-turno.spec.ts` (uno) y
`frontend/lib/borrador-turno.test.ts`. Las pruebas nuevas fallan con el código de antes. Los
números de cada corrida están en el PR.

**Queda abierto:** si el borrador se **edita** en otra pestaña u otro dispositivo (no en la
misma), el asistente no se entera y publica lo que quedó guardado, que puede no ser lo que
muestra el resumen. Es raro; está anotado en la página privada de la auditoría.
