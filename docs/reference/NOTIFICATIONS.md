# NOTIFICATIONS.md — Notificaciones (dominio)

> Avisos in-app por usuario. Modelo en
> [DOMAIN.md](../foundation/DOMAIN.md#notification--notification). Tiempo real en
> [ARCHITECTURE.md](../foundation/ARCHITECTURE.md#tiempo-real-websockets).

## Qué es

El sistema de avisos que mantiene a cada usuario al tanto de lo que le pasa a sus
turnos y conversaciones, **en tiempo real**. Reemplazó al polling anterior.

## Eventos que generan notificación

Las notificaciones son el efecto visible de los hitos del dominio. Tipos
(`NotificationType`) y cuándo se disparan:

| Tipo | Se dispara cuando… | Destinatario |
|------|--------------------|--------------|
| `new_applicant` | un trabajador se postula a un turno | comercio |
| `shift_assigned` | el comercio elige a una persona. «Te eligieron para X» dice el horario, cuánto paga (ADR-0056) y hasta qué hora puede confirmar ([ADR-0053](../adr/ADR-0053-ningun-turno-queda-trabado.md)); si se había ofrecido para ya (ADR-0034), «¡Te aceptaron! El turno es tuyo». Abre `/my-shifts?turno=<id>` | trabajador |
| `confirm_reminder` | va por la mitad del plazo y todavía no confirmó: «¿Vas? Tenés hasta las HH:MM del <día> DD/MM». Una vez por plazo; abre `/my-shifts?turno=<id>` | trabajador |
| `assignment_ended` | el turno dejó de ser suyo sin haber confirmado: se pasó el tiempo (abre `/turno/<id>` para volver a postularse, o `/feed` si ya no está disponible) o el comercio eligió a otra persona (abre `/feed`). El texto dice que no afecta la reputación | trabajador |
| `shift_confirmed` | el trabajador confirma la asistencia | comercio |
| `shift_rejected` | el trabajador rechaza la asignación. Si el turno ya había empezado, el texto dice que se reofreció (U080, ver «Turno reofrecido») | comercio |
| `shift_checked_out` | el trabajador marca la salida (check-out), o la admin la marca en nombre de un trabajador suspendido («Cerrar turno», decisión 21) | comercio |
| `check_out_reminder` | pasaron 15 minutos del fin y nadie marcó la salida: «¿Ya terminaste?» (ADR-0053). Una sola vez; abre `/my-shifts?turno=<id>` | trabajador |
| `worker_not_checked_out` | lo mismo, del otro lado: «X todavía no marcó la salida», con «Ya se fue» a mano. Una sola vez; abre `/shifts?turno=<id>`. Con la cuenta suspendida no se manda | comercio |
| `check_out_marked` | la salida la marcó el comercio («Ya se fue») u Oído a las 12 horas del fin. El texto dice que no afecta la reputación; abre `/my-shifts?turno=<id>` | trabajador |
| `shift_finish_reminder` | a las 24 h de la salida el comercio todavía no cerró el turno ([ADR-0008](../adr/ADR-0008-asistencia-simplificada-y-no-show-automatico.md), act. 2026-11-18): «Te falta cerrar un turno» / «La persona marcó la salida de "X" el martes 17/11 a las 15:00. Cerralo para poder calificarla y registrar el pago. Para que cuente como pago a tiempo, registralo hasta el jueves 19/11 a las 23:00. Si no lo cerrás, se cierra solo el viernes 20/11 a las 15:00.» (fechas reales, hora argentina; con el plazo de pago vencido, «Si registrás el pago ahora, ya cuenta como pago tardío.»); abre `/shifts`. Una sola vez; push con la política por defecto (urgencia normal: puede salir de madrugada); con la cuenta suspendida no se manda. También sale cuando la salida la marcó Oído («Marcamos la salida de X»): lo que sigue es lo mismo, cerrar el turno; ése abre `/shifts?turno=<id>` | comercio |
| `shift_paid` | el comercio marca el turno como pagado; o marca que pagó lo trabajado en un turno que canceló con la persona ya en el local (ADR-0053: «El comercio marcó que te pagó», abre `/my-shifts?turno=<id>`) | trabajador |
| `shift_reopened` | el trabajador cancela su asignación ya confirmada ([ADR-0004](../adr/ADR-0004-cancelacion-trabajador-e-insignias.md)), o se suspende la cuenta de la persona asignada o confirmada ([ADR-0024](../adr/ADR-0024-efectos-de-una-suspension.md)); el turno vuelve a buscar personal. También cuando una persona confirmada **falta** y el turno se reofrece (U080, ver «Turno reofrecido»). Y cuando la persona elegida no confirmó a tiempo (ADR-0053): abre `/shifts/<id>/candidates` | comercio |
| `shift_cancelled_late` | el comercio cancela un turno con el trabajador ya confirmado o en pleno turno (cancelación tardía, [ADR-0007](../adr/ADR-0007-no-show-y-cancelacion-tardia.md)) | trabajador asignado |
| `shift_no_show` | el comercio marca «No se presentó» (`manual`) o el sistema no vio su llegada pasado el plazo (`automatic`, scheduler de asistencia, [ADR-0008](../adr/ADR-0008-asistencia-simplificada-y-no-show-automatico.md)); el turno vuelve a buscar personal | trabajador ausente (el comercio recibe el suyo como `shift_reopened` o `shift_not_covered`, ver «Turno reofrecido»); abre `/profile` |
| `shift_cancelled` | el comercio cancela un turno asignado que el trabajador todavía no había confirmado, o el turno se cancela porque se suspendió la cuenta del comercio ([ADR-0024](../adr/ADR-0024-efectos-de-una-suspension.md)) | trabajador asignado |
| `applied_shift_cancelled` | el comercio cancela un turno con postulaciones pendientes | cada persona con la postulación pendiente |
| `applied_shift_changed` | el comercio cambia el horario de un turno con gente postulada: «Cambió un turno al que te postulaste». Subir el pago o cambiar la vestimenta no avisa, y bajar el pago no se puede ([ADR-0056](../adr/ADR-0056-lo-acordado-no-cambia.md)) | cada persona con la postulación pendiente (si además tiene una invitación sin contestar, recibe sólo la de la invitación) |
| `shift_invitation` | el comercio invita a una persona, o cambia el horario de un turno con la invitación sin contestar: «Cambió el turno al que te invitaron», con el plazo contado de nuevo (ADR-0056). Abre `/my-shifts?tab=invitaciones` | trabajador invitado |
| `applications_withdrawn` | el trabajador confirma un turno y la app retira sus postulaciones pendientes a turnos del mismo horario (U123). Un solo aviso por confirmación; abre `/my-shifts`. Push con la política por defecto | el trabajador que confirmó |
| `shift_finished` | el comercio finaliza el turno (U018), o la admin lo cierra en nombre de un comercio suspendido (decisión 21): «Cerró tu turno» / «Calificá a <comercio> por el turno "<título>".»; abre `/my-shifts?turno=<id>` (salta a «Asignados» y resalta el turno). Push con la política por defecto (24 h) | trabajador asignado (con la cuenta suspendida queda guardado y no sale push) |
| `shift_auto_finished` | Oído cerró solo el turno a las 72 h de la salida porque el comercio no lo cerró (ADR-0008, act. 2026-11-18): «Oído cerró un turno» / «Cerramos automáticamente "<título>": pasaron 72 horas desde que la persona marcó la salida. Te queda marcarlo como pagado: como pasaron más de 48 horas desde el fin del turno, cuenta como pago tardío.»; abre `/shifts`. Push con la política por defecto (24 h); con la cuenta suspendida no se manda | comercio |
| `arrival_reported` | la persona avisa que llegó y su teléfono no pudo ubicarse ([ADR-0061](../adr/ADR-0061-llegada-avisada-sin-ubicacion.md)): «<Nombre> avisó que llegó», con «confirmalo desde tu panel». El mismo tipo lleva el recordatorio a los 10 minutos («¿Llegó <Nombre>?»), el paso a revisión («Falta confirmar si <Nombre> llegó») y el cierre sin confirmar. Abre `/shifts?turno=<id>` | comercio |
| `arrival_report_answered` | lo que pasó con el aviso de llegada (ADR-0061): «El local confirmó tu llegada» (o «Oído confirmó tu llegada»), con la hora que quedó; «El local todavía no te vio» (tiene 30 minutos para marcar o avisar de nuevo); «El local dijo que todavía no te vio», cuando ya no quedaba tiempo y decide el equipo de Oído; «Estamos revisando tu llegada», que dice que no cuenta como ausencia; y «El turno se cerró sin confirmar tu llegada». Abre `/my-shifts?turno=<id>` | trabajador asignado |
| `available_now_expiring` | faltan 15 minutos para que se apague «Disponible ahora» ([ADR-0062](../adr/ADR-0062-disponible-ahora-dos-horas.md)): «¿Seguís disponible?», con la hora a la que se apaga y «Tocá para seguir 2 horas más». Una sola vez por ventana; abre el Perfil, donde la tarjeta pregunta lo mismo. Como aviso al teléfono vence a los 10 minutos, antes de que se apague |
| `problem_reported` | el comercio avisa que hubo un problema en el turno ([ADR-0057](../adr/ADR-0057-hubo-un-problema.md)): «El comercio avisó un problema». Dice que el turno queda en pausa y hasta cuándo puede contar su versión por Soporte; **no lleva el motivo ni lo que el comercio escribió**. Abre `/my-shifts?turno=<id>` | trabajador asignado |
| `worker_reported_problem` | la persona avisa que hubo un problema en el turno (ADR-0057): «<Nombre> avisó un problema», con lo mismo y sin el motivo ni lo que escribió. Abre `/shifts?turno=<id>`. Con la cuenta suspendida no se manda | comercio |
| `problem_resolved` | la administración resuelve el aviso, o se cierra solo a los 7 días (ADR-0057): «Se resolvió el aviso de tu turno», con cómo quedó y qué cambia para ella (un turno completado, una ausencia o nada) y, si trabajó una parte, que se paga igual. Abre `/my-shifts?turno=<id>` | trabajador asignado |
| `shift_problem_resolved` | lo mismo, para el comercio: «Se resolvió el aviso de un turno», con cómo quedó, si le cuenta una cancelación tardía y hasta cuándo el pago cuenta como a tiempo (48 h desde la resolución). Abre `/shifts?turno=<id>` | comercio |
| `shift_checked_out`, `check_out_reminder`, `worker_not_checked_out`, `check_out_marked`, `shift_finish_reminder` **con el turno en pausa** | los mismos hitos de la salida de siempre (ADR-0053), pero con un aviso de problema abierto (ADR-0057) el texto no pide ni promete un cierre: «El turno sigue en pausa por el aviso de problema: no hace falta que lo cierres» al comercio y «…te avisamos cuando Oído lo resuelva» a la persona (`SIGUE_EN_PAUSA_*` en `shift/domain/problema.py`). El recordatorio de las 24 h y el cierre solo de las 72 h no salen | los de siempre |
| `chat_message` | llega un mensaje nuevo en el chat del turno | destinatario del mensaje |
| `review_received` | recibió una reseña | calificado |
| `verification_reminder` | recordatorio de verificación ([ADR-0065](../adr/ADR-0065-recordatorios-de-verificacion.md)): «Subí tu constancia» al comercio con el perfil creado y sin negocio verificado ni constancia en revisión (a los 3 y a los 7 días, automático, y no en los 3 días que siguen a un rechazo; abre `/profile#verificacion`) y, a quien trabaja sin identidad verificada, cuando la administración toca «Recordarle» (abre `/profile`). El mail está apagado (`VERIFICATION_REMINDER_EMAILS_ENABLED`); prendido, va dentro del tope diario | comercio o trabajador |
| `new_positions` | una novedad de la app para todo un rol, con el deploy que la trae (`backend/scripts/novedades.py`, que corre en `scripts/startup_seed.py`). Una sola vez por persona: no se repite a quien ya tiene un aviso con el mismo `link`, y pasada su fecha tope deja de salir. La primera (2026-12-11, hasta el 15/1/2027): «Sumamos puestos nuevos» → `/profile/edit` a quien trabaja, «Ya podés pedir más puestos» → `/shifts/new` al comercio. Push con la política por defecto; a las cuentas suspendidas no les llega | cuentas activas del rol |

## Reglas de negocio

- **Cuadro de refresco (`live_refresh`), no es un aviso (VIE-01, 2026-11-19).**
  Cuando una persona retira su postulación, al comercio le llega por el socket
  de avisos `{"type": "live_refresh"}` (`NotificationRepository.request_live_refresh`):
  sin id ni texto, no se guarda, no suma a la campanita y no sale push. La
  campanita lo reconoce por no tener `id` y sólo llama a `emitLiveRefresh()`,
  así que la lista de candidatos abierta se recarga sola. Sólo llega a quien
  tiene la app abierta; el resto se pone al día al entrar o al volver a la
  pestaña. Si el socket falla, el retiro igual se hace.

- **Ausencia (`shift_no_show`), textos (U082/U089).** Mismo destinatario en los dos
  casos; cambia lo que se cuenta. El aviso tiene un solo destino, el perfil
  (`/profile`, donde se ve la ausencia); «Soporte» queda como texto, no como link.
  - Automática: título «No registramos tu llegada»; texto «No registramos tu
    llegada al turno "X" y quedó como ausencia. Si fue un error, escribinos
    desde Soporte.»
  - Manual: título «Te marcaron como no presentado»; texto «El comercio marcó
    que no te presentaste al turno "X". Esto impacta tu reputación. Si fue un
    error, escribinos desde Soporte.»
  - **El comercio recibe un aviso propio desde U080** (2026-11-18; antes no,
    decisión G3): ver «Turno reofrecido» abajo.
- **Turno reofrecido (U080, [ADR-0015](../adr/ADR-0015-turno-no-cubierto.md)).**
  Cuando quien tenía un turno lo deja con el horario ya empezado:
  - **Al comercio, un solo aviso por reapertura**, que dice qué pasó y qué
    sigue. Si se reofreció (quedan más de 2 horas y 15 minutos), con el tipo de siempre
    (`shift_reopened`; `shift_rejected` si fue un rechazo) y link a
    `/shifts/<id>/candidates`: «<qué pasó> Como ya había empezado, lo
    reofrecimos como urgente hasta las HH:MM; se paga lo que reste desde que
    llegue el reemplazo.» La hora es hasta cuándo se ofrece: 2 horas antes
    del fin del horario. Qué pasó: «No registramos la llegada de <nombre> a
    "X".» (ausencia automática, título «No registramos la llegada a tu
    turno»), «Marcaste que <nombre> no se presentó a "X".» (ausencia manual,
    título «Reofrecimos tu turno como urgente»), o el texto de la cancelación
    o del rechazo. El nombre es el de la persona que el comercio ya ve en su
    panel.
  - Si no quedaban 2 horas, el único aviso es `shift_not_covered`: «"X" quedó
    sin cubrir: <motivo> y quedan menos de 2 horas de horario, así que no lo
    reofrecimos. Podés publicarlo de nuevo.»
  - **A quienes están cerca** (`urgent_shift_nearby`, el círculo amplio y los
    favoritos; no a quien ya tuvo ese turno y lo dejó): título
    «¡Urgente! <puesto> para ahora, cerca tuyo»; texto «<comercio> necesita
    cubrir <puesto> ya: el turno empezó y va hasta las HH:MM. Paga $X por
    hora, desde que llegás. Postulate ahora.» Abre `/turno/<id>`. Uno por
    reapertura; el reloj no lo repite.
  - Si al turno reofrecido le quedan menos de 2 horas y nadie confirmó
    (`shift_not_covered`): «"X" quedó sin cubrir: lo reofrecimos como urgente
    y no se consiguió reemplazo a tiempo. Podés publicarlo de nuevo.»
  - Un turno que quedó reabierto por una ausencia **antes** de este cambio (sin
    la marca de reofrecido) conserva el texto anterior: «"X" quedó sin
    cubrir: una persona confirmada no se presentó y no se consiguió reemplazo
    a tiempo. Podés publicarlo de nuevo.» Sin ausencia previa queda el de
    siempre: «Se agotó el tiempo para cubrir "X" sin que nadie confirmara.
    Podés publicarlo de nuevo.»
- **Leídas/no leídas:** se marcan de a una al tocarlas, o todas juntas con
  "Marcar todas como leídas" en el panel de la campanita
  (`POST /notifications/read-all`). El pedido lleva `{"ids": [...]}`, los avisos
  que la campanita tenía en pantalla, y el servidor marca **sólo esos** (con
  más de 500 el cliente manda los primeros 500): un aviso que llegó mientras
  tanto, o que no entró en los 50 de `GET /notifications`, queda sin leer.
  Los ids ajenos o inexistentes se ignoran; `{"ids": []}` no marca nada. **Sin
  cuerpo** (la app vieja que quedó en caché de la PWA) marca todos los no
  leídos de la cuenta, como antes.
- **Los sockets y la revocación (límite conocido):** el socket de avisos y el de
  chat se cortan (1008) cuando vence el token con el que se conectaron, y
  cuando se revocan en bloque las sesiones de la cuenta (contraseña nueva,
  reclamo por Google, alta de dos pasos). Ese segundo corte **no cierra el
  hueco por completo**: el access token sigue valiendo hasta su `exp` (hasta 15
  min) y el handshake no mira la revocación, así que quien tenga un token
  vigente reconecta y vuelve a recibir hasta que venza. Cerrarlo pide atar el
  token a la sesión, y eso es un ADR aparte.
- **La campanita se relee** al volver a primer plano y al volver la red, con el
  mismo piso de 30 s que la reconexión del socket (`NotificationBell.tsx`).
- **Turnos cerca (`new_shift_nearby`, `urgent_shift_nearby`):** sólo a quien
  está **dentro del radio** del turno (25 km en el primer aviso, 40 km en los
  que siguen; sin distancia que medir, a quien es de su misma ciudad): fuera de
  eso no llega ni la campanita ni el push, tampoco a un favorito. El turno
  se mide desde su zona o, si se publicó sin ninguna, desde el local del
  comercio; el trabajador, desde la zona de su perfil o desde "Disponible
  ahora" mientras está prendido. Y sólo a
  cuentas con rol trabajador y activas, las mismas que pueden salir como
  candidatas ([MATCHING.md](./MATCHING.md)). Un perfil de trabajador
  colgado de un admin o de un suspendido no recibe nada.
- **Evento publicado (2026-11-14, U086): un aviso por persona, no uno por
  puesto.** Al publicar un evento (`ShiftService.create_event`) cada persona
  recibe un solo `new_shift_nearby`: «Evento X: 5 puestos cerca tuyo» (con
  «¡Urgente!» si algún puesto lo es), con la cuenta de los puestos que le
  tocan por oficio y distancia; abre `/turno/<id>` del primero. Mismo radio,
  tope por puesto, favoritos y «Disponible ahora» que un turno suelto
  (`_rank_nearby`); un evento de un solo puesto avisa como turno suelto. Las
  tandas que siguen también son un aviso por evento y por persona
  (`ShiftService.seguir_buscando`), con el radio y el tope amplios.
- **Tandas mientras nadie lo toma (2026-12-24,
  [ADR-0054](../adr/ADR-0054-avisos-que-dicen-la-verdad.md)):** la primera al
  publicar; la segunda a los 8 minutos de estar libre («Sigue libre: …» o, si
  alguien lo tuvo y lo dejó, «Se liberó: …»); y el último llamado 6 horas antes de
  empezar («¡Urgente! …»). De 0 a 8 no sale ninguna que pueda esperar. El tipo es
  `urgent_shift_nearby` sólo si el turno es urgente: lo marcó el comercio o
  empieza en menos de 6 horas. Si no, `new_shift_nearby`.
- **Si el comercio cambia el puesto o muda el turno más de 5 km (2026-12-24):** se
  avisa a la gente que corresponde ahora. La primera vez, en el momento; las que
  siguen, a los 8 minutos del último cambio, salvo que a nadie le hubiera llegado
  (`Shift.cambio_de_publico`).
- **A cuántos les llega:** 20 en la primera tanda y 40 en las que siguen, más los
  favoritos del comercio (2026-11-28). Una cuarta parte del cupo es para gente
  nueva (sin turnos hechos) con la identidad verificada, la más cercana primero
  (`shift/domain/cupo_de_avisos.py`). No le llega a quien ya tiene otro turno
  comprometido que se pisa ni a quien ya contestó sobre éste: se saca antes del
  tope, así el lugar lo ocupa la persona que sigue. El comercio lee a cuántas
  personas les llegó (`Shift.notified_count`).
- **Destino de los avisos de turno cerca:** abren `/turno/<id>`, donde la
  persona se postula. Los viejos guardados con `/feed` siguen yendo al Inicio.
- **Cada aviso abre el turno del que habla (2026-12-24):** los del comercio,
  `/shifts?turno=<id>` (el Panel va al día y marca la fila), y los de quien
  trabaja, `/my-shifts?turno=<id>` (abre la pestaña donde está, también
  «Postulaciones»).
- **Avisos a la administración (`admin_alert`, 2026-12-24, ADR-0054):** en el
  momento, a cada cuenta de administración activa, en la app y en el teléfono;
  y por mail a `ADMIN_EMAILS` con freno (por motivo, uno por hora y hasta 8 por
  día; 3 para «nadie cerca»). Motivos: alguien avisó que no cobró, un turno en
  pausa por «hubo un problema» (ADR-0057; abre `/admin/problemas`), una consulta
  de soporte (una por consulta y por hora, y de nuevo si responde después de que
  contestó la administración), una identidad sin revisar de alguien que ya se
  postuló (una por envío) y una tanda que no encontró a quién avisarle, al publicar,
  al reabrirse o en el último llamado (uno por día y por búsqueda: si cambia el
  puesto, es otra; con alguien postulado no sale). El texto no lleva el nombre de la
  persona. Lo que hace una cuenta de prueba no manda mail. Si falla, lo que la
  persona estaba haciendo queda hecho igual
  (`notification/infrastructure/admin_alerts.py`).
- **Cancelación de un turno (2026-11-13): una persona, un aviso.** Al
  asignado le llega `shift_cancelled_late` si ya había confirmado y
  `shift_cancelled` si no; a cada postulación pendiente,
  `applied_shift_cancelled` (y pasa a `rechazada`). El texto sólo nombra el
  turno: ni el motivo ni los demás postulantes. No reciben nada quien retiró
  su postulación, quien había quedado afuera al asignarse el turno
  (postulación ya `rechazada`) ni el comercio. Los avisos salen después de
  guardar la cancelación (`ShiftService._notify_shift_cancelled`): si la base
  rechaza un aviso o cae el push, la cancelación igual responde bien y el
  otro aviso sale.
- **Postulaciones retiradas al confirmar (`applications_withdrawn`, U123,
  2026-11-18).** Título «Retiramos una postulación» o «Retiramos N
  postulaciones»; el texto nombra el turno confirmado y los retirados con su
  comercio (`"Barra" en Bar Palermo`; hasta tres, el resto contado) y cierra
  con «Si el turno confirmado se cae, podés volver a postularte.» Si el aviso
  falla, la confirmación igual responde bien
  (`ShiftService._withdraw_overlapping_applications`).
- **Suspensión de una cuenta (2026-11-14, [ADR-0024](../adr/ADR-0024-efectos-de-una-suspension.md)).**
  Ningún texto dice el motivo ni que la otra cuenta está «suspendida»: dice
  qué pasó con el turno y qué sigue. Salen después de guardar cada turno y no
  hacen fallar la suspensión (`ShiftService._cancel_for_company_suspension`,
  `_reopen_for_worker_suspension`).
  - Comercio suspendido, a la persona asignada o confirmada en un turno que
    no empezó (`shift_cancelled`, abre `/feed`): título «Se canceló un turno
    tuyo»; texto «"X" se canceló. Ya no tenés que ir ni responder, y no cuenta
    en tu reputación. Mirá otros turnos cerca.» Nunca `shift_cancelled_late`:
    no es cancelación tardía.
  - Trabajador suspendido, al comercio de cada turno suyo que no empezó
    (`shift_reopened`, abre `/shifts/<id>/candidates`): título «Tu turno volvió
    a buscar personal»; texto «La persona asignada a "X" ya no puede tomarlo.
    El turno volvió a buscar personal: elegí a otra persona entre los
    postulantes.»
  - Los turnos abiertos de un comercio suspendido sólo se ocultan: nadie
    recibe aviso, y tampoco se escalan (sin `urgent_shift_nearby`).
  - Si a uno de esos turnos ocultos se le pasa el horario, vence igual («no
    cubierto») pero **no sale `shift_not_covered`** a la cuenta suspendida: ni
    en la app, ni push, ni mail (decisión 22, 2026-11-18,
    `ShiftService.mark_not_covered`). Si la cuenta se reactiva después, tampoco:
    el comercio lo ve como «No cubierto» en su panel.
  - **«Cerrar turno» de la admin (decisión 21, 2026-11-18).** Sólo a la parte
    activa (y, si las dos están suspendidas, a nadie). A una cuenta suspendida
    no le llega nada al celular; el aviso que
    le toque queda guardado en la app, como el resto (ADR-0024, punto 4 de la
    actualización del 2026-11-18).
    Trabajador suspendido, al comercio (`shift_checked_out`, abre `/shifts`):
    título «Marcamos la salida de un turno»; texto «Oído marcó la salida de
    <nombre> en "X" a las HH:MM, porque no pudo marcarla. Ya podés cerrar
    el turno.» (la hora sola: el aviso se puede leer otro día). Respeta «ningún texto dice que la otra cuenta está suspendida»:
    explica por qué la marcó Oído sin decir el motivo. Si falla, el turno igual queda con la salida
    (`ShiftService._notify_company_admin_check_out`). Comercio suspendido, al
    trabajador: el `shift_finished` de siempre («Cerró tu turno»).
- **Un aviso rechazado por la base no rompe la sesión del pedido
  (2026-11-13):** el adaptador (`SqlAlchemyNotificationRepository`) la deja
  usable y propaga el error. Vale para todos los avisos: quien atrapa el
  error para que el aviso no rompa su acción puede seguir usando la sesión.
- **Destino de los avisos de cancelación:** al asignado, `/my-shifts` (el
  turno sigue en «Asignados», marcado como cancelado); al postulante,
  `/feed`: su postulación ya no figura en ninguna lista y lo útil son los
  otros turnos.
- **No son la fuente de verdad del estado:** son un reflejo. El estado real vive
  en el turno / la reseña. (Ver nota de "eventos" abajo.)

## Entidad

`Notification`: `user_id`, `type` (`NotificationType`), `title`, `message`,
`read`, `created_at`.

## "Eventos" (aclaración de arquitectura)

Staffya **no tiene un bus de eventos formal**. Estas notificaciones se crean como
**efecto dentro del caso de uso** que produce el hito (al asignar, confirmar,
etc., el servicio crea la `Notification` y la empuja por WebSocket). Si en el
futuro se introduce un bus/outbox para desacoplar estos efectos, debe registrarse
como **ADR** y documentarse en `EVENTS.md` (fase de reglas operativas). Ver
[ARCHITECTURE.md](../foundation/ARCHITECTURE.md#eventos).

## Fuera de alcance (hoy)

- **Push nativo** (más allá del WebSocket in-app), email, SMS, WhatsApp: son
  integraciones externas futuras (fase de integraciones).
