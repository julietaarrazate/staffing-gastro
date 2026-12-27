# «Publicar para un evento», hecho a mano (#976)

Pedido: Julieta (2026-12-27), sobre los dibujos aprobados «evento v2».

La versión en tres pasos se seguía sintiendo un formulario. Cambia cómo se ve y
cómo se toca; la lógica (borrador, no publicar dos veces, tope de 25, paso en la
dirección, chequeo del asistente, pedido al servidor) queda igual.

- Paso 1: bloque negro con el total y las personas; puestos como fichas con el
  tono del oficio; el pago es una cifra que se toca.
- Paso 2: `components/turno/CuandoEs` (tira de días, −/+ de media hora, franjas,
  selector del teléfono para otro día u otra hora). Queda lista para «Publicar
  turno», todavía sin conectar.
- Paso 3: el nombre se escribe en tiza en el bloque negro, la comanda es un
  ticket y los extras son fichas.
- En la compu el total vive en el «Resumen» y el bloque negro no lo repite.
- El borrador suma `medias` (opcional): un día sin horas, u horas sin día, no se
  pierden al recargar. Un borrador anterior se lee igual.
- «−»/«+» de una hora vacía ponen una de partida (20:00 al entrar; cuatro horas
  después al salir), a la vista y corregible.

## Correcciones de la revisión, mismo día

- Un año de cinco cifras o un borrador con la fecha rota ya no tiran la
  pantalla: lo que no es una fecha o una hora queda sin elegir.
- Con un pago sin cargar no se muestra ni se anuncia un total parcial.
- «−»/«+» de «Entra» llevan el día al cruzar la medianoche, también en el
  horario propio de un puesto.
- «Hoy» cambia solo si la pantalla queda abierta pasada la medianoche (`lib/use-hoy.ts`): se mira
  cada medio minuto y al volver a la pantalla.
- A 320 px las franjas van en un renglón; en la compu las fichas llenan el
  ancho y adentro de la tarjeta no hay otra caja con borde y sombra.
- En oscuro la ficha elegida de Mozo/a va blanca, como en «Tu oficio».

## Tercera vuelta, el mismo día: el estilo del almanaque

Pedido: Julieta. La segunda vuelta (bloques negros, fichas llenas de color y tarjetas con
sombra) no le gustó: «muy colorincho, muy cargado, muy saturado». Pidió algo «más parecido a lo
que fue el almanaque y los vencimientos», sin perder funcionalidad y tocando sólo las partes que
parecen un formulario. Lo de arriba queda como historia; lo que vale es esto:

- **Un solo objeto por pantalla**: el almanaque al armar el evento, la comanda al publicar, la
  ficha en el perfil. Lo demás es una lista calma con renglones finos.
- **Cargar algo es una hoja corta que sube** (en la compu, un cartel): puesto, horario, lugar, oficio.
- **El color es chico y dice algo**: sólo el cuadradito del oficio, como los íconos de los servicios.
- El evento pasa de tres pasos a dos: «El evento» y «Publicar».
- El taco del almanaque es una pieza compartida (`components/almanaque/Taco.tsx`) entre
  «Servicios» y el evento.

## La opción D, la elegida, el mismo día

Pedido: Julieta, sobre la lámina de tres opciones. Es la de arriba (la C) con:

- Los cuadraditos de ícono, todos en negro. El color sale de un solo renglón de
  `app/globals.css` (`--cuadro-fondo` y `--cuadro-tinta`), para poder aclararlo.
- Las listas dentro de una tarjeta blanca de esquinas 22px y los rótulos en
  mayúsculas chicas.
- «−», «+», flechas de mes y volver: en el gris biselado de Administración.

Y tres ajustes prometidos: «Seguir» queda siempre a la vista arriba del menú;
con el día elegido el almanaque se achica a un renglón («Sábado 9 de enero»,
cuántos días faltan) y con un toque vuelve; el paso «Publicar» lleva los íconos
en negro.

Al probarlo salieron y se arreglaron: el taco tapaba el «Seguir» en pantallas
bajas; el cartel de la compu había perdido su cruz (queda pegada arriba); un
puesto que venía elegido desaparecía de la grilla al destildarlo; con la letra
al doble el título de la hoja no entraba a 320 px.

Las E2E del evento y del perfil se reescribieron para estas pantallas (las que
traía el guardado eran de un borrador posterior). El aspecto espera el visto
bueno de Julieta.

## Lo que encontró el revisor, el mismo día

- La hoja «Sumar un puesto» mostraba más personas de las que entraban si, con un
  puesto a medio cargar, se sumaba gente en otro: ahora muestra las que suma.
- El puesto a medio cargar se guarda con el resto del borrador (`puestoNuevo`):
  no se pierde al recargar ni al salir y volver.
- Elegir la primera zona rehacía la hoja «Lugar»: se perdía lo buscado, el aviso
  de la ubicación y el foco del teclado.
- Una hoja abierta se cierra al cambiar de paso con el navegador.
- Entre «Seguir» y el menú de abajo asomaban letras de la lista: va tapado.

Cada uno con su prueba, que falla con el código de antes.

## Los íconos, en gris

Pedido: Julieta, sobre la lámina con tres versiones; eligió la 2. Los cuadraditos
pasan de negro a gris claro con el ícono en tinta, y el puesto elegido va en
tomate, como en «Publicar turno»: en claro Oído es blanco, gris y tomate. Queda
un solo cuadradito (`components/ui/Cuadro.tsx`), sin la versión negra ni sus dos
variables de color.
