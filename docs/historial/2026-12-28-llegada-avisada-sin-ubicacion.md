# Llegada avisada: quien no logra ubicarse avisa que llegó y el comercio lo confirma

**Pedido:** Abril (28/12), en la auditoría antes de la beta: todo lo de geolocalización
antes de abrir. Aprobó el dibujo «hoy / propuesta» número 7 y sus tres decisiones; los
detalles que el dibujo no cubría los dejó en manos de quien coordina («lo que sea mejor
para el sistema»).

**Qué cambió:** cuando «Llegué» falla porque el teléfono no logra ubicarse, en vez de un
cartel que no ofrecía nada aparece una hoja, «No encontramos tu ubicación», con «Avisar que
llegué» y «Probar de nuevo». El aviso no es una llegada: la tarjeta pasa a decir «Llegada
avisada» y «Avisaste que llegaste a las 18:42. Falta que ‹local› lo confirme». Al comercio
le llega el aviso y en su panel el botón del turno es «Sí, llegó» (un toque; la llegada
queda con la hora del aviso y ese turno no entra en la puntualidad) y en «Más», «Todavía
no llegó». Mientras el aviso está sin contestar no cae la ausencia automática ni el
comercio puede marcar «No se presentó»: a esa hora el turno pasa a la administración, que
lo resuelve en `/admin/problemas` → «Llegadas sin confirmar» («Sí, llegó» / «No se
presentó»). La ficha de la persona en administración muestra cuántas veces avisó sin
ubicación.

**Lo que encontró la revisión, y cómo quedó** (otro agente intentó romperlo antes de subir):

1. «Todavía no llegó» con el turno en revisión, o pasadas las dos horas, borraba el aviso y
   la pasada siguiente del reloj marcaba la ausencia, justo después de decirle a la persona
   «no te cuenta como ausencia». Ahora, si faltan menos de 30 minutos para la ausencia
   automática (o ya pasó, o está en revisión), el aviso no se borra: queda anotado que el
   comercio dijo que no (`shifts.arrival_declined_at`) y decide la administración, que ve
   las dos versiones.
2. «Sí, llegó» movía la puntualidad con la hora del aviso, al revés de lo decidido. Ahora
   esa llegada no suma ni resta (`Shift.arrival_confirmed_from_report`) y al comercio no se
   le pregunta «¿Llegó a horario?» al cerrar.
3. Con un aviso pendiente el comercio podía dejarla ausente de un toque con «No se
   presentó». Ahora primero contesta el aviso (la pantalla no lo ofrece y el servidor lo
   rechaza).
4. Una confirmación tardía (la administración, al tercer día) dejaba al comercio fuera del
   plazo de pago. Ahora el plazo cuenta desde la confirmación (`Shift.payment_due_from`),
   también en el recordatorio de cierre.
5. Segunda vuelta: «Todavía no llegó» y enseguida «No se presentó» la dejaban ausente con
   dos toques. Ahora, después de un «Todavía no llegó», la persona tiene 30 minutos para
   marcar la llegada o avisar de nuevo y en ese rato nadie la marca ausente
   (`Shift.no_show_blocked_until`).
6. Segunda vuelta: en un turno corto, «Todavía no llegó» cerca del fin borraba el aviso
   cuando ya no se podía avisar de nuevo. Ahora el tiempo que queda se mide también contra
   el fin del turno, y ese caso va a la administración.
7. Segunda vuelta: al comercio se le decía «llegó 20 min tarde» de una llegada avisada, que
   no entra en la puntualidad. Ya no (`llegadaDe` en `frontend/lib/shift-next-step.ts`).

Lo técnico ([ADR-0061](../adr/ADR-0061-llegada-avisada-sin-ubicacion.md)):

- Dominio: `backend/app/modules/shift/domain/entities.py` (`report_arrival`,
  `confirm_reported_arrival`, `decline_reported_arrival`, `send_arrival_to_review`,
  `auto_no_show`, `arrival_report_pending`), plazos en `domain/punctuality.py`, textos en
  `domain/mensajes.py`.
- Casos de uso: `shift/application/llegada_avisada.py` (`LlegadaAvisadaMixin`); el reloj,
  `_llegada_avisada` dentro de `run_attendance_check` (`shift/application/scheduler.py`).
- API: `POST /shifts/{id}/report-arrival` (persona), `confirm-arrival` y `decline-arrival`
  (comercio), `GET /admin/arrival-reviews` y `POST /admin/arrival-reviews/{id}/resolve`
  (`shift/api/problem_routes.py`); `GET /admin/today` suma `arrival_reviews` y la ficha de
  la persona, `arrival_reports`. Queda en el registro como `resolver_llegada`.
- Avisos nuevos: `arrival_reported` (al comercio) y `arrival_report_answered` (a la
  persona). Migración `0088`.
- Web: `frontend/lib/llegada-avisada.ts`, la hoja y la tarjeta en
  `app/my-shifts/page.tsx`, «Sí, llegó» y «Todavía no llegó» en
  `components/ShiftActions.tsx`, `components/admin/LlegadasSinConfirmar.tsx` y el aviso de
  «Hoy» en `app/admin/page.tsx`.
- Pruebas: `backend/tests/test_llegada_avisada.py`, `frontend/lib/llegada-avisada.test.ts`,
  `components/ShiftActions.test.tsx` y `frontend/e2e/llegada-avisada.spec.ts` (persona,
  comercio y administración, en claro y oscuro, celular y compu).

**Por qué así:** una persona parada en la puerta sin señal no tenía cómo decir que había
llegado y, si el comercio no tocaba «Ya llegó», a las dos horas recibía una ausencia. Se
descartó aceptar la llegada sin ubicación (deja sin sentido la ubicación), un código en el
local (pide algo al comercio antes de la beta) y que el silencio del comercio valga como
llegada (se prefirió que decida la administración).

**Queda abierto:** los plazos (10 minutos para el recordatorio, 30 de mínimo antes de la
revisión, 7 días para el cierre solo), que el comercio no pueda marcar «No se presentó» con
un aviso pendiente y que un «Todavía no llegó» tardío lo resuelva la administración son
decisiones de quien coordina: Abril o Julieta las pueden cambiar. Los Términos todavía no
nombran el aviso de llegada (va con el cambio de textos legales). No está probado en un
teléfono real sin señal.
