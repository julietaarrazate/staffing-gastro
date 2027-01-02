# Panel del comercio: el evento es una tarjeta que se abre y los cancelados van en un renglón

**Pedido:** Abril («Sí, programá el Panel así», sobre los dibujos del evento y de
los cancelados). Lo del evento lo había encontrado Julieta probando el 27/12.

**Qué cambió:** en `/shifts`, en el teléfono y en la compu:

- Cada evento es **una sola tarjeta**: el día, el nombre, el horario y cuánto
  falta. Se abre: un renglón por puesto (los que buscan gente se abren con las
  acciones de siempre), el lugar, el total, «Ver postulantes» y «Cancelar
  evento». Va primera en su semana; si es de una semana que viene, bajo «Más
  adelante», sin repetir sus puestos. Los puestos con alguien ya elegido siguen
  con su tarjeta.
- Los cancelados y los no cubiertos van en un renglón **«Cancelados»** cerrado al
  final; abierto, un renglón gris por turno, y tocar uno muestra su tarjeta. El
  cancelado al que falta pagarle lo trabajado sigue con su tarjeta, bajo «Falta
  pagar»; recién pagado se queda ahí por el resto del día («Cancelados para
  revisar»), para que no desaparezca debajo del dedo.
- La semana vacía se dice en una línea cuando abajo hay algo para mirar.

Código: `frontend/components/employer/EventoPanel.tsx` y `CanceladosPanel.tsx`,
`frontend/components/ui/FilaQueSeAbre.tsx`, `frontend/lib/eventos-del-panel.ts`,
`vaAlRenglonDeCancelados` (`frontend/lib/panel-comercio.ts`),
`frontend/app/shifts/page.tsx` y `components/employer/PanelCompu.tsx`. Sin
cambios en el servidor.

**Por qué así:** el evento era un renglón que no se abría y «Más adelante» lo
repetía por persona; los cancelados, tarjetas enteras con rojo, eran lo único
que se veía en una semana sin otra cosa.

**Decisiones de la programación:** ningún turno queda representado por una
tarjeta que no está donde se lo habría visto: la tarjeta del evento está el día
(y en la semana) de cada turno que representa, y en «Más adelante» si alguno es
posterior y no está ya arriba; con turnos en días distintos dice el rango y cada
puesto su día y horario. Con varios turnos buscando en un puesto, abierto va un
bloque por turno («Lugar 1», «Lugar 2»…) con sus propias acciones; el diálogo de
cancelar dice cuál es, y el renglón se cierra después. Un cancelado marcado como
pagado con un «no cobré» sin resolver no baja a «Cancelados». En «Más adelante»,
si el evento ya tiene gente elegida, «Ver esa semana» reemplaza al toque sobre
la fila. Un puesto cambiado a otra semana queda como tarjeta suelta en la suya.

**El domingo a la noche** (Panel y «Mis turnos»): si alguien ya salió para allá
o ya llegó, el turno se muestra hoy aunque empiece pasadas las 12
(`enCaminoOLlego`, `frontend/lib/semana.ts`), y no se repite en «Más adelante».

**Queda abierto:** los cancelados de semanas que vienen siguen como filas en «Más
adelante». Un cancelado con «no cobré» sin resolver queda con su tarjeta en su
semana: pasada esa semana no se trae a hoy.
