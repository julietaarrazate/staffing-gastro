# Landing «Pase»: los dos lados pasan a ser una frase con tarjetas que cruzan al bajar (sin PR todavía)

**Pedido:** Abril (2026-12-21). Después de ver dos propuestas nuevas fuera
del repo, eligió dejar la landing como está y cambiar una sola cosa: el
efecto de la portada de antiwebslop.com (una frase quieta en el centro y
tarjetas que pasan y la rodean) en lugar de «la parte del mapa que cambia»,
y que ese efecto sea el cambio entre local y trabajador, «así no tenemos
repetido dos segmentos». Va en la rama `claude/gallant-hopper-4xkenx`,
**sin PR**, para verlo en la vista previa y decidir si pasa a producción.

**Qué cambió:**

- **Los dos lados** (`pase/DosLados.tsx`) ya no muestran los planos del
  barrio. Sobre negro queda una frase por lado («Personal verificado, cerca
  de tu local» / «Encontrá trabajo en gastronomía, por turno y cerca
  tuyo») y la pastilla «Necesito personal | Quiero
  trabajar», ahora blanca sobre negro.
- **La fila de tarjetas** (`pase/Pasada.tsx`, nuevo): diez tarjetas
  cuadradas en una sola fila que cruza de derecha a izquierda con el
  scroll. Al acercarse al centro, una sube y la siguiente baja, y crecen:
  la fila se abre alrededor de la frase y se vuelve a cerrar. La forma se
  midió en antiwebslop.com (sube o baja con cos² de la distancia al centro)
  y se ajustó: mientras la tarjeta pasa por el ancho de la frase queda
  arriba o abajo del todo, y crece lo que entra en la pantalla (hasta
  1,36), porque el bloque del centro de Oído es más alto.
- **Cada tarjeta tiene dos caras** y la pastilla las da vuelta: del lado
  del local, el pedido en tiza, la comanda, las cuatro personas de ejemplo,
  «Identidad verificada», el pin «A 3 cuadras», «4,9 en 23 turnos» y el
  sello «¡Oído!»; del lado de quien trabaja, diez turnos publicados con
  puesto, local, horario, pago y cuadras.
- **Es la única sección que queda fija al bajar** (tres pantallas de
  recorrido; 2,6 en el celular). Antes la landing no fijaba nada. Con
  «reducir movimiento» no se fija: la frase y, debajo, las tarjetas quietas
  en grilla. Sin JavaScript, los dos lados van uno debajo del otro con sus
  ejemplos escritos como lista (la misma lista que lee el lector de
  pantalla cuando hay tarjetas).
- **Debajo, el botón de alta del lado elegido, solo.** El aviso de que las
  personas, los locales y los pagos son de ejemplo (antes, el rótulo
  «Ejemplo» de cada lista) **ya no está en la página**: se propuso pasarlo
  al pie en letra chica y Abril pidió borrarlo.
- **«Abrimos barrio por barrio. Creá tu cuenta ahora y te avisamos el día
  del arranque.» ya no está** debajo de los botones del inicio ni en el
  cierre (pedido de Abril; dijo que Julieta, que había escrito el texto, ya
  lo sabe). Lo mismo sigue en la primera pregunta, «¿Oído ya está
  disponible?». Se fue `AVISO` de `pase/datos.ts`.
- **La frase del local** pasó de «Alguien libre, a pocas cuadras» a
  «Personal verificado, cerca de tu local»: Abril pidió algo que el dueño
  de un bar entienda más rápido. Lo que Oído verifica es la identidad; la
  tarjeta «Identidad verificada» que pasa al lado lo aclara.
- **La frase de quien trabaja** pasó de «Turnos cerca tuyo, cuando
  quieras» a «Encontrá trabajo en gastronomía, por turno y cerca tuyo»: a
  Abril «turnos» sola no le terminaba de decir que es un trabajo, y eligió
  esta.
- **Se fueron** `pase/Camino.tsx`, `pase/Turnos.tsx` y `pase/Plano.tsx`
  (quedan en el historial de git), y de `globals.css` el sello del plano
  (`.pase-oido`) y el aro que late (`.pase-late`). `TURNOS` de
  `pase/datos.ts` pasó de tres a diez.
- `e2e/landing.spec.ts` al día: las pruebas del plano pasaron a ser «la
  fila pasa con el scroll y se abre alrededor de la frase, sin pisarla» y
  «la pastilla cambia la frase y da vuelta las tarjetas»; la de «reducir
  movimiento» ahora mira también que esta sección no quede fija.

**El problema antes de la solución** (`pase/Problema.tsx`, nuevo; pedido
de Abril el mismo día, por una recomendación de quien hizo Anti Web Slop:
«antes de contar la solución, contar el dolor»). Entre el inicio y los dos
lados, sobre el mismo negro, un párrafo grande sin tarjetas ni íconos: «Son
las seis de la tarde y se cayó el mozo de la noche. Llamás a los de
siempre, escribís en tres grupos y nadie contesta. A cuatro cuadras hay
alguien libre que no se enteró.» Se enciende palabra por palabra mientras
se baja y no queda fijo; sin encender, las palabras van en blanco al 50 %
(5,3:1), así que se leen igual. Sin JavaScript y con «reducir movimiento»
está encendido entero. Abril eligió ese texto entre tres; pasó `check_copy`
sin hallazgos. Referencias de la biblioteca: la frase que se enciende de
Real Food y el párrafo blanco y gris de Linear. En el celular va antes de
la comanda aparte.

**El cierre** quedó un rato en negro pleno y volvió a mostrar el fondo
(pedido de Abril: «sumale lo mismo a la parte de abajo que quedó negra»):
mientras el cierre está en pantalla, `Fondo` se marca `data-cierre` y
muestra la foto de cocina, con un velo en `Cierre` para que el título se
lea.

**El fondo del inicio cambia de foto con el oficio** (pedido de Abril, que
vio una versión de Julieta donde la imagen cambia con el oficio y pidió
hacerlo con la palabra que cambia en el título). `Fondo` tiene una foto
por oficio a pantalla completa (`public/landing/pase/oficios/`: mozo,
bartender, barista, cocinero) y `PuestoQueCambia` escribe el oficio en
`data-oficio`; el CSS funde una con otra. Hay cuatro fotos para ocho
puestos (`FOTO_DEL_PUESTO` en `datos.ts`). Cada foto se apaga distinto
(`brillo`) para que el título se lea. Sale la foto del riel de comandas
(generada; el tono naranja se notaba), que sigue en las pantallas de
acceso. Las doce fotos de banco de `public/landing/` no le gustaron a
Abril.

> **Bloquea el paso a producción:** las cuatro fotos se tomaron de
> squareup.com (fondos de su página de inicio; el pie del sitio dice
> «© 2026 Block, Inc.») por indicación expresa de Abril, para ver cómo
> queda. No hay licencia confirmada. Antes de publicar hay que
> reemplazarlas, con el mismo nombre, por fotos propias o de banco libre.
> Además, tres de las cuatro son recortes desenfocados (delantal, luces,
> café): sólo la de cocina muestra el oficio.

**Contraste (lo pidió Abril en el mismo mensaje):** se midieron todos los
textos de la landing renderizada, a 1440 y a 390 px. Sobre negro, todos dan
7:1 o más; en el resto, 4,5:1 o más. El hallazgo del puntaje («57 % del
texto sobre oscuro por debajo de 7:1») venía sobre todo del lado tomate de
quien trabaja, que ya no está. Lo único que sigue en el límite es el texto
negro del pie sobre el tomate (4,51:1): no sube sin cambiar el color del
pie, y eso es identidad, así que **no se tocó**.

**Queda abierto:**

- **Para confirmar con Julieta antes de producción:** que la landing ya
  no dice a la vista que las personas, los puntajes y los turnos de las
  tarjetas son inventados; que una sección
  quede fija al scroll (la landing tenía la regla de no fijar nada, con una
  prueba) y que se va el plano animado. Siguen abiertas las dos de la
  entrada anterior (precios sin sección y la voz en precios y ausencias).
- **La frase va sola.** La primera versión tenía un renglón gris debajo de
  cada frase; Abril lo vio en la vista previa y pidió sacarlo («le da un
  poco de slop»). «Te paga el local, directo y sin comisión» ya no se lee
  en esta sección: sigue en la pregunta «¿Cuánto cuesta?».
- **Ejemplos provisorios:** siete de los diez turnos son inventados para
  llenar la fila (los tres primeros son los de siempre). Abril los ajusta
  después.
- El pie tomate con texto negro a 4,51:1: decidir si se cambia.
- Volver a medir el Slop Score cuando se renueve el cupo semanal.
- Antes de abrir el PR: la E2E completa en la sesión y la revisión de otro
  agente.
