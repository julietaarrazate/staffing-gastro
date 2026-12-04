# El Panel del comercio en la compu, en tarjetas (ADR-0033)

**Pedido:** Julieta (2026-12-01) eligió, sobre cuatro maquetas, la opción 4 del Panel
(`docs/design-system/propuestas/compu-tarjetas/panel.png`): un lienzo, tarjetas de una
misma familia en la grilla, una protagonista con el cielo difuminado y una fila de
indicadores. Es la primera pantalla de [ADR-0033](../adr/ADR-0033-la-compu-en-tarjetas.md).

**Qué cambió:** desde 1024 px el Panel (`/shifts`) deja el cielo de franja y la hoja.
Arriba, el encabezado en una fila: «Hola, Julieta», la bajada con el día («Hoy tenés 2
turnos · 1 sin cubrir · 6 personas esperan tu respuesta») y a la derecha «Publicar
evento» y «Publicar turno» (el único ámbar; la barra de arriba no lo repite en el
Panel). Fila 1: la protagonista con el turno que más importa (hoy sin cubrir con
postulantes → próximo sin cubrir → en marcha → próximo turno; sin nada por delante, el
vacío con el último turno) y al costado «Para atender» (elegir, cerrar, marcar el pago,
publicar un borrador; tres y «Ver todo»), o «En marcha» o los atajos si no hay nada. Fila
2: turnos de la semana, cubiertos, por cubrir y postulantes esperando. Fila 3: «Esta
semana» con la tira compacta y la semana entera agrupada por día (hoy, después los días
que vienen y al final, bajo «Antes en la semana», los que ya pasaron; tocar un día filtra
y volver a tocarlo suelta), cada turno como
fila compacta con el pago y sus extras, y al costado «En marcha», «Pedile a Oído» y
«Atajos», a su altura y pegados arriba al bajar (no se estiran con una lista larga). Todo sale de `GET /shifts/me` y de lo que ya se pedía (la calificación de cada
turno terminado: la fila dice «Calificar» o «Tu calificación» con las estrellas).
Revisión independiente del mismo día: «Para atender» suma los confirmados ya terminados
sin la llegada marcada; sin perfil, cargando y error tienen su forma de tarjeta; un
turno que busca y ya empezó dice «Empezó sin cubrir»; la madrugada cuenta como la noche
anterior; un asignado sin confirmar no está «en marcha».
Piezas comunes en `globals.css` («La compu en tarjetas (ADR-0033)»): `--cielo-difuso`,
`.lienzo-compu`, `.tarjeta-compu`, `.tarjeta-compu-cabeza`, `.encabezado-compu`,
`.tarjeta-protagonista`, los botones y pastillas de la compu, y la letra de la compu
(`--color-ink` `#0D131A` en claro desde `lg`, en todas las pantallas). Código:
`components/employer/PanelCompu.tsx` (nuevo), `app/shifts/page.tsx` (elige la
composición con `useEsCompu`; la lógica, los diálogos y las acciones son los mismos),
`components/SemanaTira.tsx` (`compu`), `components/ShiftActions.tsx` (`compacta` y
`pistaDelTurno`), `components/employer/TurnoPanel.tsx` (`AvisoPagoBajo`,
`ViajeDelTurno`, para no duplicarlos), `components/Navbar.tsx`, `lib/panel-comercio.ts`
(`protagonista`, `enMarchaAhora`, `pendientesDelComercio`, `postulantesEsperando`).
Tests: `e2e/compu-tarjetas-panel.spec.ts` (nuevo, 1440 y 1920 + 390) y los del Panel en
la compu que medían el cielo y la hoja, actualizados con «ADR-0033».

**Por qué así:** la composición es otra, no la misma más ancha, así que la compu dibuja
`PanelCompu` y el celular y la tablet siguen con `CieloPanel` y la hoja sin tocarlos
(capturas a 390 y 820 iguales a las de `main`). Las filas compactas reusan
`ShiftActions` (elegir, pagar, cerrar, «Ya llegó», chat y «Más» con lo demás) en vez de
botones nuevos. La lista no esconde turnos: la maqueta mostraba sólo hoy, pero eso dejaba
fuera de la vista las acciones de los demás días.

**Queda abierto:** las demás pantallas siguen con la cáscara de ADR-0032 (ya con la letra
noche azul) hasta que migren. Las sugerencias de la maqueta en «Pedile a Oído» («Repetí
el turno del sábado») no van: el asistente no recibe un pedido armado; va un ejemplo.
