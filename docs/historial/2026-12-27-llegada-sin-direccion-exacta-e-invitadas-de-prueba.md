# La llegada no se traba con sólo el barrio, las invitadas nacen de prueba y cuatro arreglos del evento (#981)

**Pedido:** Abril (2026-12-27), siguiendo lo que Julieta encontró probando en su teléfono ese día
(publicó un evento de prueba, «Aperol», y lo miró como comercio y como quien trabaja). Es el
primer PR de ese plan: lo que puede trabar un turno o mostrarle algo de prueba a gente real, y
tres arreglos chicos de la pantalla del evento. «Mañana» de 8 a 16 lo aceptó Abril.

**Qué cambió:**

- **Quien llega puede marcar la llegada aunque el turno sólo tenga barrio.** Un turno o un evento
  «en otra zona» guarda como punto el centro del barrio, y la llegada pedía estar a 300 metros de
  ese punto: con Palermo elegido, en Plaza Serrano contestaba «Tenés que estar en el local (estás
  a 1301 metros)», y a las 2 horas la persona figuraba ausente. Ahora, sin dirección escrita no
  se rechaza por distancia, ni la llegada ni la salida antes de hora (`Shift.has_exact_location` y
  `_ensure_at_venue`, `backend/app/modules/shift/domain/entities.py`). Con dirección sigue igual.
- **Las cuentas invitadas («Explorar sin cuenta») nacen marcadas de prueba** (`guest_login`,
  `backend/app/modules/identity/application/services.py`), y la migración `0086` marca las dos que
  ya existen. Lo que publica una invitada ya no le llega a gente real ni entra al mapa del sitio
  ni a la web pública; una invitada sólo ve lo de otras cuentas de prueba (ADR-0049).
- **El evento en el local lleva su dirección**, como el turno suelto (`armarPedido`,
  `frontend/lib/evento.ts`; `frontend/app/shifts/new-event/page.tsx`). El servidor ya la aceptaba;
  la web no la mandaba. La página pública sigue sin mostrar la dirección de un evento.
- **«Mañana», de 8 a 16**, entre los horarios de siempre (`FRANJAS`, `frontend/lib/cuando.ts`), y
  los cuatro se leen como cosas que se tocan (`frontend/components/turno/Horas.tsx`): en claro
  parecían apagados.
- **«Vestimenta» marca el renglón entero** al tocarlo, con sus esquinas, en lugar de un recuadro
  negro de puntas rectas (`RenglonCampo`, `frontend/components/ui/Renglon.tsx`).
- **«Publicar evento» apagado lleva a lo que falta:** si sólo falta el nombre, tocarlo sube hasta
  ese campo y le pone el foco (`frontend/app/shifts/new-event/page.tsx`).

**Por qué así:**

- Lo que dice que el punto es exacto es la **dirección escrita**, que sólo lleva lo publicado en
  el local. Se descartó una columna nueva: cuando «en otra zona» pida la dirección exacta (falta,
  ver abajo), todo turno la va a tener y la regla queda igual. Mientras tanto, en un turno con
  sólo el barrio la llegada se puede marcar desde cualquier lado (dentro del horario): se eligió
  eso antes que dejar a alguien ausente estando en el lugar. Los eventos en el local publicados
  antes de este cambio no tienen dirección: tampoco se miden.
- **Lo que se pierde, y se sabe:** un comercio que marcó su punto en el mapa con «Usar mi
  ubicación» y no escribió la dirección tiene el punto exacto pero ninguna dirección: sus turnos
  tampoco miden la llegada (antes sí). No se lo puede distinguir del comercio que eligió sólo el
  barrio, al que hoy se le rechaza a la gente en la puerta. Lo encontró la revisión.
- Las pruebas que arman un turno «en el local» ahora le ponen dirección (`tests/_plazos.py`,
  `tests/test_attendance.py`): es lo que hace la web.
- La migración no desmarca al volver atrás: no se sabe cuáles marcó la administradora a mano, y
  dejarlas de prueba es el lado seguro.

**Pruebas:** cada arreglo tiene una que fallaba con el código de antes. Servidor:
`tests/test_attendance.py` (sólo el barrio, dirección en blanco, evento en el local y en otra
zona), `tests/test_salida_sin_marcar.py`, `tests/test_cuentas_de_prueba.py` (nacen marcadas, lo
que publican no le llega a gente real, la migración). Web: `lib/evento.test.ts`,
`lib/cuando.test.ts`, `e2e/evento-con-zona.spec.ts`, `e2e/evento-a-mano.spec.ts`,
`e2e/evento-en-pasos.spec.ts`. Los resultados están en el PR.

**Una prueba del Panel que fallaba a veces** (`frontend/e2e/panel-botones.spec.ts`, «con "reducir
movimiento" el día cambia sin correr»; entró el mismo día con el #979). Dio rojo en la corrida de
GitHub de este PR, que no toca el Panel. La causa: con «reducir movimiento» la regla global de
`globals.css` deja todo cambio de estilo en 0,01 ms, y la copia del círculo del día hereda el
color que cambia al tocarlo; son dos parpadeos que viven hasta el cuadro siguiente, y la prueba
los contaba como si el círculo hubiera corrido cuando miraba antes de ese cuadro. Ahora cuenta
sólo la animación del círculo (`useMarcaQueCorre`), que es lo que quiere comprobar. La app no
cambió. Repetida 25 veces en la sesión: 300 de 300. Otro agente la revisó: sacó a propósito la regla de
«reducir movimiento» y la prueba lo detectó 10 de 10.

**Queda abierto:**

- La prueba hermana de `panel-botones.spec.ts` («el círculo del día corre hasta el que se toca»)
  mira si el círculo está corriendo después del toque: la animación dura 360 ms, y si la máquina
  tarda más que eso en mirar, daría 0. No se la vio fallar. Para dejarla firme habría que contar
  las veces que se arma la animación, no si sigue viva.
- «En otra zona» tiene que pedir la dirección exacta y dejar ajustar el punto, en el turno y en
  el evento; hasta entonces esos turnos no miden la llegada. Falta decidir quién ve esa dirección.
- El alta y el perfil del comercio tienen que pedir la dirección escrita cuando el punto se marca
  con «Usar mi ubicación» (`frontend/components/map/MapAddressPicker.tsx`), y hay que ver cuántos
  comercios tienen hoy punto y no dirección.
- A mano, en producción: el evento «Aperol» de la cuenta invitada deja de verse cuando corre la
  migración; conviene cancelarlo igual.
- Lo que la marca de prueba cambia para una invitada: un mensaje suyo a Soporte ya no le manda
  mail a la administración (queda en la lista), y «Ver como» sobre ella deja escribir.
- Con la letra del teléfono agrandada al doble y 320 px de ancho, «Mediodía» puede no entrar en
  su botón. Sin medir.
- El resto de lo que encontró Julieta (abrir el evento desde el Panel, «Más adelante» repetido,
  «Buscar» agrupado, publicar un turno en menos pasos) va en los PR que siguen, con dibujo antes.
