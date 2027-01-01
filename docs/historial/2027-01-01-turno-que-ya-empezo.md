# Un turno que ya empezó: nadie se postula después, y a quien eligen tarde se la espera desde que confirmó

**Pedido:** Abril, auditoría antes de la beta (2027-01-01): «hacé por importancia todo lo que
necesita cerrarse antes de la beta». Son los hallazgos A1 y A2 de la auditoría, que esperaban
una decisión. Abril dejó esas decisiones en quien coordina («lo que sea mejor para el
sistema»); se aplicó lo que la auditoría recomendaba.

**Qué cambió:**

- **Postularse a un turno que ya empezó.** Antes se podía: quien lo tenía guardado, o abierto
  de antes, se postulaba horas después del inicio. Ahora el servidor contesta «Este turno ya
  empezó: ya no se puede postular» y las pantallas sacan el botón.
- **Cinco minutos de margen.** Un turno ya se podía publicar hasta cinco minutos después de
  empezar, pero publicado así no lo veía nadie. Ahora se ofrece y acepta postulaciones hasta
  cinco minutos después del inicio: una sola regla para publicar, ver y postularse.
- **Elegir a alguien con el turno ya empezado.** Se sigue pudiendo. Pero a esa persona se la
  espera desde que confirmó, no desde un inicio que ya había pasado cuando la eligieron. Antes
  figuraba «tarde» aunque llegara a los diez minutos, y el comercio le podía marcar «No se
  presentó» enseguida. A quien eligieron antes del inicio y confirmó tarde se la sigue
  esperando desde el inicio. Lo que se paga no cambia.
- **El servidor dice desde cuándo se espera a la persona** (`expected_from`, sólo a las
  partes) y las pantallas dejan de repetir la cuenta.
- **Tampoco «llegó 45 min tarde».** A quien eligieron con el turno empezado, el comercio la
  lee «llegó al local», sin minutos: esos minutos se contaban contra un inicio que ya había
  pasado cuando la eligió. Al cerrar tampoco se le pregunta «¿Llegó a horario?», y si el
  comercio toca «Ya llegó» sólo confirma la llegada, sin elegir «a horario» o «tarde».
- **Invitar con el turno ya empezado.** Ya no se puede: la invitación nacía vencida y al
  rato el comercio recibía «nadie aceptó» por una invitación que nadie llegó a ver. El
  servidor contesta «Este turno ya empezó: ya no se puede invitar. Podés elegir entre quienes
  se postulen». Vale también para un turno vuelto a ofrecer.
- **Soporte.** Un reclamo se puede atar a un turno abierto hasta cinco minutos después del
  inicio: la misma regla que ver y postularse (antes se cortaba justo en el inicio).

**Dónde:** `shift/domain/entities.py` (`is_open_for_applications`, `taken_after_start`,
`no_show`, `arrival_late_minutes`, `company_check_in`), `shift/application/services.py` (el
aviso de «Ya llegó»), `shift/infrastructure/repositories.py` (`list_open`),
`application/application/services.py` (`apply`, `_ahora`), `application/api/routes.py`
(409 `turno_ya_empezo`), `shift/api/schemas.py` (`expected_from`),
`shift/domain/invitacion.py` (`sigue_buscando`, `TurnoEmpezadoNoInvitableError`),
`shift/application/invitaciones.py` y `shift/api/routes.py` (el 409 de invitar),
`support/infrastructure/repositories.py` (el margen al atar un reclamo). En las pantallas:
`frontend/lib/turno-reofrecido.ts` (`yaEmpezo`, y `esperadoDesde` usa lo que manda el
servidor), `frontend/lib/applications.ts` (el 409 nuevo avisa que el turno deje de
ofrecerse), Guardados (`app/my-shifts/page.tsx`) y el detalle (`components/ShiftDetail.tsx`)
dicen «ya empezó» en lugar de ofrecer el botón, e Inicio, Buscar y el mapa sacan el turno
cuando el servidor contesta que ya empezó. Decisión escrita en
[ADR-0015](../adr/ADR-0015-turno-no-cubierto.md) y
[ADR-0008](../adr/ADR-0008-asistencia-simplificada-y-no-show-automatico.md), actualizaciones
del 2027-01-01.

**Pruebas:** `backend/tests/test_turno_empezado.py`, diecisiete; de las doce primeras, siete
fallan con el código de antes, y la de invitar, las dos de «llegó tarde» y las dos de «Ya
llegó» fallan sin su arreglo. En las pantallas: `lib/turno-reofrecido.test.ts` y `lib/applications.test.ts`
(unitarias), cuatro casos nuevos en `components/ShiftDetail.test.tsx` (el detalle: son los
que corren en GitHub, porque los de Playwright del detalle necesitan la API simulada; esa
prueba ahora tiene el reloj fijo unas horas antes de su turno, que es de septiembre), tres
casos nuevos en `e2e/saved-shifts.spec.ts` (Guardados) y cuatro en
`e2e/compu-tarjetas-detalle.spec.ts` (el detalle, que sólo corre con la API simulada de
`turno-api-simulada.ts`). Guardados y el detalle se miraron dibujados con un turno ya
empezado, a 390 y a 1280, en claro y en oscuro. La prueba de postularse desde Guardados tenía el reloj dos días
después del turno: se lo puso unas horas antes, que es el caso que quiere probar. El contrato
con las pantallas (`frontend/e2e/contrato/respuestas.json`) suma `expected_from` y
`location_id`; su escenario «en camino» armaba el turno con la hora argentina sin zona, que el
servidor lee como UTC, así que el turno figuraba empezado hacía dos horas: se corrigió. Las pruebas de otras áreas que arman turnos con fechas fijas no se tocaron: el chequeo
nuevo tiene su reloj (`_ahora`) y `tests/conftest.py` lo deja quieto, igual que el del horario
de un turno nuevo.

Sí hubo que tocar las ayudas que arman «un turno confirmado que ya empezó». Creaban el turno
con el inicio en el pasado y elegían a la persona en el momento, que con la regla nueva es
otra historia (elegida con el turno empezado: se la espera desde que confirmó y el turno no le
mueve la puntualidad), y cincuenta y seis pruebas de ausencias, cobertura, puntualidad, cierre
y cobro dejaban de probar lo suyo. Lo mismo las que crean el turno a futuro, eligen a la
persona y después corren el inicio al pasado en la base. Ahora esas ayudas dejan anotado que a
la persona la eligieron antes del inicio: `tests/_turno_empezado.py` (`elegida_antes` para
quien mueve la fila con su sesión, `elegida_antes_de_empezar` para quien va por la API, y
`empezar_turno` y `correr_reloj_del_turno` corren también `assigned_at`), y la usan
`_turno_completado.py` (`ciclo_real`), `test_attendance.py`, `test_scheduler.py`,
`test_shift_not_covered.py`, `test_turno_reofrecido.py`, `test_cierre_automatico.py`,
`test_llegada_avisada.py` y `test_full_shift_lifecycle.py`. Ninguna afirmación de esas pruebas
cambió; el caso nuevo se prueba aparte, en `test_turno_empezado.py`. En las pantallas,
`deContrato` (`frontend/e2e/contrato.ts`) mueve `expected_from` junto con el inicio cuando un
spec cambia `start_at` y no dice otra cosa: si no, quedaba el del contrato, de otro día, y
«No se presentó» no aparecía (`llegada-avisada.spec.ts`).

**Revisión:** otro agente intentó romperlo y lo rechazó la primera vez. Encontró: la
invitación que nacía vencida; que la prueba de privacidad de `expected_from` no podía fallar
(ahora mira también a una persona postulada que no tiene el turno y a una de afuera); que
soporte seguía con la regla vieja; y que un teléfono con la hora atrasada seguía ofreciendo
«Postularme» después de que el servidor contestara que el turno había empezado (ahora Guardados
y el detalle se quedan con lo que dijo el servidor). Cada arreglo tiene su prueba, que falla
sin él: `test_no_se_invita_a_un_turno_que_ya_empezo_aunque_siga_ofreciendose`,
`test_open_shift_that_started_two_minutes_ago_can_still_be_tied`
(`test_support_referencia.py`) y los casos del 409 en `saved-shifts.spec.ts` y
`compu-tarjetas-detalle.spec.ts`.

La segunda revisión dio por buenos esos cuatro arreglos y las ayudas de prueba, y lo volvió a
rechazar por una cosa: la puntualidad no se movía, pero el comercio seguía leyendo «Ana llegó
45 min tarde» (`Shift.arrival_late_minutes` y `llegadaDe`, en `frontend/lib/shift-next-step.ts`,
medían contra el inicio). Arreglado en los dos lados, con dos pruebas del servidor (una de
punta a punta por la API: ni minutos tarde, ni pregunta al cerrar, ni muestra de puntualidad)
y un caso en `lib/shift-next-step.test.ts`; las tres fallan sin el arreglo. Dejó además una
nota que es decisión de producto y queda anotada en el ADR-0008: a quien eligen dos minutos
antes del inicio se la espera desde el inicio, aunque confirme dentro de su plazo con el
turno ya empezado.

La tercera vuelta lo aprobó con una nota, también arreglada: el «Ya llegó» del comercio
seguía preguntando «¿Llegó a horario?» por alguien a quien había elegido tarde, la hoja decía
«queda registrado en su puntualidad» (no era cierto) y, si elegía «Llegó tarde», a la persona
le llegaba «el comercio indicó que llegaste tarde». Ahora esa hoja sólo confirma («¿Ya
llegó?» → «Sí, ya llegó»), el servidor no guarda «a horario» ni «tarde» para quien tomó el
turno empezado y el aviso no lo dice. Le pasaba desde antes al reemplazo de un turno
reofrecido; queda arreglado para los dos. Pruebas: dos del servidor en
`test_turno_empezado.py` y una en `components/ShiftActions.test.tsx`; fallan sin el arreglo.
