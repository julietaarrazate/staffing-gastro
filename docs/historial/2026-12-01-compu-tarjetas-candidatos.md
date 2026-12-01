# Candidatos en la compu, en tarjetas (ADR-0033)

**Pedido:** Julieta (2026-12-01) aprobó la maqueta de Candidatos
(`docs/design-system/propuestas/compu-tarjetas/candidatos.png`). Cuarta pantalla de
[ADR-0033](../adr/ADR-0033-la-compu-en-tarjetas.md). Celular, tablet y `/workers/[id]` no cambian.

**Qué cambió:** desde 1024 px, `/shifts/[id]/candidates` va sobre el lienzo, sin cielo ni nube ni hoja.
Encabezado de una fila: la vuelta («Volver al panel», cuadrada de 44 px), «Se postularon N» y debajo el turno
(puesto en negrita · cuándo, y « · barrio» si el turno trae `city` o `address`). Grilla 5 + 7 con las dos
columnas arrancando a la misma altura:
- Izquierda: la lista en una tarjeta, con las pestañas como selector segmentado (Postulantes N ·
  Recomendados N), filas separadas por una raya, la elegida con el relleno del campo y un anillo azul hondo de
  2 px, y «Elegir» como botón secundario chico. Vacíos, errores y avisos van adentro de esa tarjeta; con la
  lista vacía ocupa todo el ancho y el vacío va centrado. Debajo, «Si algo falla» en su tarjeta.
- Derecha: la ficha de la persona elegida en tres tarjetas. La protagonista (cielo difuso): avatar, nombre con
  edad en una línea, ciudad, «Identidad verificada», el corazón de favoritos, «Elegir a <nombre>» (el único
  ámbar; con identidad sin verificar, el aviso de siempre en su lugar) y los indicadores (turnos hechos,
  puntualidad, calificación, experiencia) sólo con los datos que existen; sin ninguno, «Nuevo en Oído». «Sobre
  <nombre>» con «Ver ficha completa», la presentación, los puestos, Nivel, Disponibilidad, Idiomas,
  Certificaciones, el CV y las insignias; y «Reseñas» con su cuenta. Carga y error de la ficha, en esas tarjetas.
- Código: `app/shifts/[id]/candidates/page.tsx` (la misma carga, orden, asignación y «¡Oído!»; `useEsCompu` para
  el reparto), `candidate/FichaCandidato.tsx` (las tres tarjetas), `candidate/CandidatoFila.tsx`,
  `candidate/GuaranteeCard.tsx` (`enTarjeta`), `profile/FichaTrabajadorContenido.tsx` (`enTarjetas` y
  `FavoriteToggle` exportado con `variante="corazon"`: la misma lógica de favoritos, una sola llamada),
  `WorkerReviews.tsx` (`onCount`), `ui/SegmentedControl.tsx` (`variante="segmentado"`, mismo rol y teclado),
  `lib/use-pegajosa.ts` y `app/globals.css` («La compu en tarjetas»: `.segmentado-compu`,
  `.boton-compu-cuadrado`, `.lista-candidatos-compu`, `.fila-candidato-compu`, `.indicadores-ficha-compu`,
  `.costado-compu[data-libre]`).
- Pruebas: `e2e/compu-tarjetas-candidatos.spec.ts` (nuevo, 1440, 1920, 1024, de noche y 390) y el caso
  «Candidatos a 1440» de `e2e/compu-panel-candidatos-mis-turnos.spec.ts`, que medía el cielo de franja, la hoja
  y la lista de 420 px, reescrito con comentario «ADR-0033».

**Por qué así:** el cielo y la hoja se vuelven encabezado y lienzo con las piezas de Publicar (`.cielo-compu`,
`.hoja-tarjetas`, `.pantalla-compu`). La ficha de `/workers/[id]` se comparte con una prop y no se duplica.
La ficha queda pegada arriba sólo si entra entera en la ventana (`usePegajosa`): pegada y más alta que la
pantalla se cortaría, y el brief prohíbe el contenedor con scroll propio. La pastilla «Garantía» de la maqueta
no entró: «Si algo falla» se llamaba «Garantía Oído» hasta el 2026-11-26 y se cambió porque los Términos dicen que
Oído no garantiza la asistencia. Con 1024 px el nombre y las acciones no caben en una fila: las acciones bajan
a su renglón a la derecha en vez de achicar el nombre.

**Queda abierto:** nada.
