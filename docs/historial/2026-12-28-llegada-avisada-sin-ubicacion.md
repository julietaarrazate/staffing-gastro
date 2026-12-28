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
queda con la hora del aviso) y en «Más», «Todavía no llegó». Mientras el aviso está sin
contestar no cae la ausencia automática: a esa hora el turno pasa a la administración, que
lo resuelve en `/admin/problemas` → «Llegadas sin confirmar» («Sí, llegó» / «No se
presentó»). La ficha de la persona en administración muestra cuántas veces avisó sin
ubicación.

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
revisión, 7 días para el cierre solo) y que el comercio conserve «No se presentó» con un
aviso pendiente son decisiones de quien coordina: Abril o Julieta las pueden cambiar. No
está probado en un teléfono real sin señal.
