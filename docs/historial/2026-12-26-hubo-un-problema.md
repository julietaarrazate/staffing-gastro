# «Hubo un problema»: avisar que un turno salió mal antes de que se cierre solo (#964)

**Pedido:** Julieta, al retomar la auditoría antes de la beta: «que cualquiera de las dos
partes pueda avisar que un turno salió mal antes de que se cierre solo». Pidió la
propuesta primero, con lo que hacen otras apps, y dejó las cinco decisiones en manos de
quien coordina («si vos me garantizás que eso es lo mejor para el producto, vamos con
eso»). Es el arreglo que faltaba antes de abrir.

**Qué cambió:**

- **Quien trabaja** tiene «Hubo un problema» en su turno de «Mis turnos», desde que marcó
  la llegada y hasta que el turno se cierra. Elige qué pasó (la mandaron a casa antes, no
  era lo acordado, hubo maltrato, otro) y puede contarlo.
- **El comercio** tiene lo mismo en «Más» del turno, con sus motivos (se fue antes, no
  hizo el trabajo, hubo maltrato, otro).
- **El turno queda en pausa:** no se cierra ni se cancela (ni a mano ni solo) y no le
  cambia la reputación a nadie. Cada parte lo ve dicho en su turno. A la otra se le avisa
  sin el motivo ni lo escrito, con 48 horas para contar su versión por Soporte.
- **La administración** recibe su aviso, ve en «Hoy» que hay un turno en pausa y lo
  resuelve en una pantalla nueva, `/admin/problemas`, con una de cuatro salidas: se
  trabajó, se trabajó una parte, la persona se fue o no trabajó, el comercio no la dejó
  trabajar. Cada una pide confirmación y dice qué cambia. Queda en el registro.
- **Si nadie lo resuelve en 7 días**, se cierra solo y sin efectos para nadie.
- Los plazos de pago («pago a tiempo» y «Todavía no cobré») corren desde la resolución.

Lo técnico, por capa:

- Dominio: `backend/app/modules/shift/domain/problema.py` (motivos por parte, resultados,
  plazos y textos) y la entidad (`Shift.report_problem`, `resolve_problem`, `problem_open`,
  `can_report_problem`, `payment_due_from`; guardas en `finish`, `cancel` y
  `admin_close_plan`).
- Casos de uso: `shift/application/problemas.py` (mixin de `ShiftService`); el reloj,
  `run_problem_check` en `scheduler.py`. La consulta se abre por el puerto que ya usaba
  «Todavía no cobré» (`PaymentReportOpener.open_problem_ticket`).
- Datos: migración `0084` (siete columnas opcionales y un índice parcial).
- Rutas: `shift/api/problem_routes.py`. `POST /shifts/{id}/problem` sólo para la persona
  asignada o el comercio dueño (cualquier otro, 404); las de administración, con su rol.
  `GET /admin/today` suma `open_problems`.
- Avisos: cuatro tipos nuevos y un motivo de aviso a la administración
  (`docs/reference/NOTIFICATIONS.md`).
- App: `frontend/lib/problema.ts`, `components/HuboUnProblema.tsx`,
  `app/admin/problemas/page.tsx`; se tocaron `app/my-shifts/page.tsx`,
  `components/ShiftActions.tsx`, `components/worker/TurnoSuave.tsx`,
  `lib/shift-next-step.ts`, `lib/cancelar-turno.ts`, `lib/panel-comercio.ts`,
  `components/employer/PanelCompu.tsx`, `app/admin/page.tsx` y el registro.
- Pruebas: `backend/tests/test_hubo_un_problema.py`, `frontend/lib/problema.test.ts`,
  `components/HuboUnProblema.test.tsx`, `e2e/hubo-un-problema.spec.ts`; la pantalla nueva y
  los turnos en pausa entraron al guardián de diseño; `e2e/contrato/respuestas.json`
  regenerado (los turnos traen los campos nuevos).

**Por qué así:** está en [ADR-0057](../adr/ADR-0057-hubo-un-problema.md), con lo que se
descartó y lo que hacen Instawork, Brigad y Qwick. En corto: la pausa es una marca y no un
estado nuevo, para poder volver a la versión anterior (ADR-0052); nada se aplica solo,
porque con pocas cuentas un aviso falso le costaría la reputación a la otra parte sin que
nadie lo mire; y la otra parte responde por Soporte, que ya es una conversación con la
administración.

Mirando las pantallas dibujadas aparecieron cuatro cosas que las pruebas no veían, y se
corrigieron en el mismo cambio:

- En la compu, «Para atender» seguía pidiendo «Cerrá el turno de Ana» con el turno en
  pausa. Ahora no lo pide, y si avisó la persona lleva a contar la versión del comercio.
- Las cuatro salidas de la administración, en el celular, eran letra negra sobre blanco:
  no se leían como botones.
- El aviso de «Hoy» se perdía como letra chica.
- Las opciones del diálogo salían en el azul del navegador; van en tinta.

Dos trampas de las pruebas, para quien siga:

- `beforeEach(() => mock.mockReset())` devuelve el mock, y Vitest lo toma como la limpieza
  de la prueba: lo llama al terminar. Con un mock que rechaza, la prueba falla después de
  pasar. Va con llaves.
- En Playwright, una captura de página entera (`fullPage`) cerraba en la compu el menú o
  el diálogo abierto: con algo abierto, la captura va sólo de lo visible.

**Queda abierto:**

- **Los Términos** no describen todavía este paso: entra en la versión nueva de los textos
  legales (fase 4 de la auditoría).
- La pantalla `/admin/problemas` no está en el menú de la administración: se llega desde
  el aviso de «Hoy» y desde el aviso que recibe la administración. Si con el uso hace
  falta, se suma al menú.
- Que valga lo que dijo quien avisó cuando la otra parte no contesta (lo hacen otras
  apps) se revisa cuando haya volumen.
