# ADR-0061 — Llegada avisada: quien no logra ubicarse avisa que llegó y el comercio lo confirma

**Estado:** aceptado · **Fecha:** 2026-12-28 · **Pedido:** Abril (auditoría antes de la
beta, geolocalización: «cualquier incidencia que pueda aparecer sobre este tema es muy
importante antes de la beta»). Aprobó el dibujo «hoy / propuesta» el 28/12 con las tres
decisiones que traía; los detalles que el dibujo no cubría los dejó en manos de quien
coordina («lo que sea mejor para el sistema») y están marcados abajo como tales.

Completa [ADR-0008](./ADR-0008-asistencia-simplificada-y-no-show-automatico.md) (la llegada se
marca con la ubicación del teléfono y la ausencia cae sola), [ADR-0047](./ADR-0047-puntualidad-sin-llegada-marcada.md) (puntualidad
real y «Ya llegó» del comercio), [ADR-0007](./ADR-0007-no-show-y-cancelacion-tardia.md)
(ausencia) y sigue la forma de [ADR-0057](./ADR-0057-hubo-un-problema.md) (un turno que
espera a la administración, con cierre solo y sin efectos).

## Contexto

La llegada se marca tocando «Llegué», y el servidor la acepta sólo con la posición del
teléfono cerca del local. Si el teléfono no logra ubicarse (sin permiso, sin señal en un
subsuelo, GPS apagado) la pantalla decía «No encontramos tu ubicación. Probá de nuevo cerca
de una ventana o al aire libre» y no ofrecía nada más. La persona, parada en la puerta, no
tenía cómo decir que había llegado.

Lo que seguía dependía del comercio: desde la hora de inicio puede tocar «Ya llegó». Si no
lo hacía, a las dos horas el reloj interno marcaba la **ausencia automática**: una ausencia
en la reputación de alguien que estaba trabajando, y el turno otra vez publicado.

## Decisión

1. **Sólo después de intentarlo.** «Avisar que llegué» aparece en una hoja cuando «Llegué»
   falló por no poder ubicar el teléfono. No se ofrece de entrada ni reemplaza a la llegada
   con ubicación, que sigue siendo el camino normal. La hoja deja también «Probar de nuevo».
2. **El aviso no es una llegada.** El turno sigue confirmado. Queda anotada la hora del
   aviso (`arrival_reported_at`) y al comercio le llega «‹Nombre› avisó que llegó», con el
   motivo: su teléfono no pudo ubicarse.
3. **El comercio contesta con un toque.** En su panel, el botón del turno pasa a ser
   «Sí, llegó»; en «Más», «Todavía no llegó».
   - **«Sí, llegó»**: la llegada queda registrada **con la hora del aviso**, no la del
     toque del comercio. No pregunta si fue a horario, ni ahí ni al cerrar el turno: la
     puntualidad de ese turno **no suma ni resta**, haya avisado temprano o tarde. Esa
     hora la declaró la persona; ningún teléfono la midió.
   - **«Todavía no llegó»**, con tiempo por delante: el aviso se borra, a la persona se
     le avisa («marcá tu llegada o avisá de nuevo: tenés 30 minutos»), y el turno vuelve
     a las reglas de siempre (puede marcar con ubicación, avisar de nuevo, y corre la
     ausencia automática). **Durante esos 30 minutos el comercio no puede marcar «No se
     presentó»** (`Shift.no_show_blocked_until`), ni el reloj: sin eso, dos toques
     seguidos del comercio la dejaban ausente sin que pudiera hacer nada. Si avisa de
     nuevo, el comercio vuelve a tener que contestar.
   - **«Todavía no llegó»**, sin tiempo: si faltan menos de 30 minutos para la hora de la
     ausencia automática o para el fin del turno (pasado el fin ya no se puede avisar), si
     ya pasaron, o si el turno ya está en revisión, el aviso **no se borra**. Borrarlo le
     marcaría la ausencia a alguien que dijo que llegó, sin que pueda hacer nada. Queda anotado que el comercio dijo que
     no (`arrival_declined_at`), el turno pasa a revisión (o sigue ahí) y decide la
     administración, que ve las dos versiones. A la persona se le dice que el local dijo
     que todavía no la vio y que no cuenta como ausencia. El comercio todavía puede decir
     «Sí, llegó».
4. **Mientras hay un aviso sin contestar no cae la ausencia automática.** A la hora en que
   hubiera caído, el turno pasa a **revisión de la administración**: aparece en
   `/admin/problemas` («Llegadas sin confirmar») con aviso a la administración, y a las dos
   partes se les dice («no te cuenta como ausencia»). La administración resuelve «Sí, llegó»
   (igual que el punto 3) o «No se presentó» (la ausencia de siempre, con sus efectos y un
   texto propio). El comercio puede seguir contestando mientras tanto.
5. **Se cuenta, y no pesa.** Cada aviso suma uno en la ficha de la persona
   (`worker_profiles.arrival_reports`), que la administración ve en `/admin/personas/‹id›`
   y en la lista de revisión («ya avisó sin ubicación N veces»). No entra en ningún
   puntaje ni en el orden de candidatos: sirve para detectar a quien lo usa seguido.

### Detalles decididos por quien coordina (los puede cambiar Abril o Julieta)

- **Cuándo pasa a revisión:** a las 2 horas de la hora de llegada esperada (el mismo plazo
  de la ausencia automática), pero nunca antes de 30 minutos desde el aviso, para que el
  comercio tenga tiempo de contestar.
- **Recordatorio al comercio:** uno solo, a los 10 minutos del aviso («¿Llegó ‹Nombre›?»).
- **Si nadie resuelve:** a los 7 días de entrar en revisión el turno se cierra solo y
  **sin efectos para nadie**: se cancela sin ausencia, sin turno completado, sin
  cancelación tardía y sin gastar el plan.
- **No se puede avisar con el turno terminado.** Pasada la hora de fin, el camino es
  Soporte.
- **Con un aviso pendiente** no salen el recordatorio de llegada a la persona ni el
  «todavía no marcó la llegada» al comercio: ya se sabe por qué no la marcó.
- **Con un aviso sin contestar el comercio no puede marcar «No se presentó»** (ADR-0007)
  de un toque: la pantalla no lo ofrece y el servidor lo rechaza. Primero contesta el
  aviso. Si dice «Todavía no llegó» con tiempo, puede marcar la ausencia recién 30 minutos
  después, si la persona no marcó la llegada ni avisó de nuevo; sin tiempo, decide la
  administración. Así quien dijo que llegó nunca queda ausente sin haber tenido un rato
  para contestar o sin que alguien de Oído mire el caso.
- **El plazo de pago cuenta desde la confirmación tardía.** Si «Sí, llegó» (del comercio
  o de la administración) llega con el turno ya terminado, el «pago a tiempo» del
  comercio y el «todavía no cobré» de la persona corren desde ese momento, no desde el
  fin del turno (igual criterio que [ADR-0057](./ADR-0057-hubo-un-problema-en-el-turno.md)
  con un problema resuelto después).

## Consecuencias

- Una persona que llegó y no pudo ubicarse deja de recibir una ausencia automática.
- Aparece un camino para decir «llegué» sin haber llegado. Lo acotan tres cosas: el aviso
  no vale hasta que el comercio lo confirma, lo ve la persona del local que tiene delante a
  quien llegó o no, y el contador queda a la vista de la administración.
- La hora de llegada de estos turnos es la que declaró la persona, confirmada por el
  comercio. Por eso no entra en la puntualidad.
- La administración tiene una lista más para mirar. Sin llegadas en revisión no se dibuja.
- La base suma cuatro columnas en `shifts` y una en `worker_profiles` (migración `0088`),
  todas con valor por omisión: la versión anterior sigue andando (ADR-0052).

## Lo que se descartó

- **Aceptar la llegada sin ubicación directamente.** Vacía de sentido la ubicación.
- **Un código o QR en el local.** Pide que el comercio imprima o muestre algo antes de la
  beta; queda como idea.
- **Que el aviso valga solo si el comercio no contesta.** Convierte el silencio del
  comercio en una llegada; se prefirió que decida una persona de la administración.
