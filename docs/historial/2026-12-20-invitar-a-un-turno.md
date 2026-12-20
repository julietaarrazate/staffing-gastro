# Invitar a un turno (PR por abrir)

**Pedido:** Julieta. «Los comercios deben poder invitar a personal cercano,
más cuando nadie se postula; el trabajador elige si quiere ir; que no se
pisen si invita a muchos; una invitación por trabajador por turno.» Después
sumó: invitar persona por persona (sin envío masivo), 10 vigentes por turno,
vencimiento según la urgencia, que el comercio vea quién dijo que no o no
respondió, sólo a quien tiene «Recibo turnos», 5 por persona por día, la
nota bajo «Voy», el empujón del Panel y la medición.

**Qué cambió:** el comercio invita desde la ficha («Invitar a un turno» →
elige el turno), desde Buscar con `?turno=` («Invitar» en cada persona) y
desde «Recomendados» (al lado de «Elegir»). Quien trabaja recibe «{Comercio}
te invita: {Puesto} {cuándo}, ${pago}», ve «Te invitaron» en el Inicio y la
pestaña «Invitaciones» en «Mis turnos», y dice «Voy» (queda confirmada en
el momento) o «No puedo». Si otro llegó antes: «Este turno ya se cubrió».
El Panel cuenta las invitaciones de cada turno, dice cuando los postulantes
no se pueden elegir porque les falta verificar la identidad («Ver
postulantes» sin tomate) y empuja a invitar gente cerca si pasó el plazo
sin postulantes; si nadie aceptó, llega un aviso.

Técnico: tabla `shift_invitations` (migración `0079`), dominio
`backend/app/modules/shift/domain/invitacion.py`, casos de uso
`shift/application/invitaciones.py`, rutas en `shift/api/routes.py`,
chequeo `run_invitation_round_check` en el planificador, dos tipos de aviso
nuevos, `eligible_applicants_count` y los conteos de invitaciones en
`GET /shifts/me`, `identidad_verificada`/`falta_verificar` en
`/matching/search`, exportación y borrado en `shift/infrastructure/account_data.py`.
Frontend: `components/employer/Invitar.tsx`,
`components/worker/Invitaciones.tsx`, `lib/invitaciones.ts`, Panel
(`lib/panel-comercio.ts`, `CieloPanel`, `PanelCompu`), eventos de PostHog
en `lib/analitica.ts`. Tests: `backend/tests/test_invitaciones.py`,
`frontend/lib/invitaciones.test.ts`, `frontend/e2e/invitar-a-un-turno.spec.ts`.

**En el mismo PR (pedido: Julieta):** Buscar del comercio sin la dirección
del local cargada mostraba Retiro (el centro por defecto), ni donde estaba
ella ni el local. Ahora busca desde donde está (la ubicación del navegador)
y lo dice: «Desde donde estás ahora · Cargá la dirección del local para
buscar desde ahí». Si niega el permiso o no hay ubicación, no se inventa un
punto: vista amplia de CABA sin marcador y «Completar ubicación del local».
Con local cargado, igual que antes (`frontend/app/search/page.tsx`,
`frontend/components/WorkerSearchMap.tsx` con `zoom`). En «Mis turnos», la
pestaña «Invitaciones» aparece sólo si hubo invitaciones (con cuatro, los
nombres se recortaban a 320 px), y en la ficha «Invitar a un turno» va sin
tomate (ahí el único acento son las estrellas).

**Por qué así:** está en
[ADR-0046](../adr/ADR-0046-invitar-a-un-turno.md). Una tabla aparte y no
una postulación más, porque la invitación no abre el CV ni cuenta como
postulación. «Voy» confirma de una porque la persona ya eligió ir; la
carrera entre invitados (o con el comercio eligiendo a otro) la resuelve la
concurrencia optimista del turno. Se descartó «Invitar a todos los
cercanos»: Julieta prefirió que el comercio elija a quién.

**Queda abierto:** invitar a eventos con varios puestos (fase 2); registrar
el uso del plan al completar el turno (otro ADR). El tope de 10 vigentes no
lleva lock: con dos invitaciones simultáneas al mismo turno puede quedar en 11.
