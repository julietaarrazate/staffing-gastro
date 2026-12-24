# Landing: los mismos márgenes que el encabezado, y tiempo para leer

**Pedido:** Julieta (2026-12-24), por escrito y con medidas: usar casi todo el ancho en la
compu, que cada mensaje se llegue a leer antes de que empiece el efecto que sigue y que el
scroll sea siempre de quien mira. El plan lo aprobó con un cambio: «¿Te falta alguien hoy?»
queda en el medio, con la foto detrás, así que **el cierre no se tocó**.

## Qué cambió

**En la compu, desde 1024 px**

- **Un solo margen,** `clamp(2.5rem, 3vw, 4rem)`: 40 px a 1280, 58 a 1920 y 64 de tope. Es
  `--pase-margen`, en `.pase-margenes` (`globals.css`), y lo usan el encabezado, el inicio,
  la hora y el globo de Martín, las dos puntas del mosaico, el panel del mapa y el pie.
- **El título del inicio crece con la pantalla:** 72 px a 1024, 82 a 1280, 98 a 1536 y 123 a
  1920; antes eran 72 siempre. Lo frena también el alto, para una notebook baja. La persona
  queda en el medio, entre el título y la comanda. El velo entra desde el borde izquierdo.
- **El pie:** logo, rubro y derechos a la izquierda; redes y legales a la derecha. El «oído»
  gigante sigue de borde a borde.

**En todas las pantallas: la escena de Martín**

| Pantallas de scroll | Antes | Ahora |
|---|---|---|
| «Perdón, hoy no llego», quieto | 0 | 0,4 |
| Se achica y aparece la gente | 0,8 | 0,7 |
| La pregunta, quieta | 0,25 | 0,8 |
| La tarjeta crece y es el mapa | 0,65 | 0,85 |
| El mapa, fijo | 0,1 | 1 |
| En total, con la pantalla en la que se ve | 2,8 | 4,75 |

- **La pregunta** entra entera (antes, palabra por palabra) y se queda hasta que la tapa el
  mapa. Antes se borraba y quedaba un hueco negro.
- **Pedís, Elegís y Llega** se cuentan solos al abrirse el mapa, de corrido, en unos siete
  segundos (antes 18): quien viene llega en 2 (antes 9). Bajar los apura y no saltea ninguno;
  subiendo vuelve el anterior y ahí se queda.
- **Quien toca, manda:** si alguien eligió a Diego, bajar no lo devuelve a «Elegís» ni trae a
  Lucía. Con el foco del teclado adentro del mapa, el scroll no cambia nada.
- **Al cambiar de lado** se cuentan los tres otra vez. Si alguien sube en el medio, se corta en
  el paso que trae el scroll (lo encontró la revisión: seguía solo hasta «Llega»).
- **Una inercia corta** entre el scroll y la escena: es `acercar()`, la del cierre. Los saltos
  del teclado van directos.
- Mientras se lee la pregunta, las fotos se acomodan apenas adentro de su marco (de 1,08 a 1).

## Después de verlo en el celular (Julieta, el mismo día)

La primera versión traía cada paso del mapa con el scroll, como decía el pedido, y el mapa
quedaba fijo 1,6 pantallas. Al recorrerla en su teléfono, Julieta pidió tres cosas:

- **La comanda repetía el mapa:** las dos escribían el mismo pedido, y la comanda venía después
  de que en el mapa ya había llegado alguien. En el celular **se sacó su pantalla**
  (`ComandaAparte`); desde una tablet sigue al lado del título.
- **«Pedís» muestra un pedido y no lo explica:** «Un mozo hoy de 21 a 2, pago 70.000», más
  grande y en dos renglones. La frase queda sólo para el lector de pantalla.
- **Que se vea entero y sin bajar:** los tres pasos pasan solos, y el mapa llega hasta el borde
  de abajo. Al bajar, el navegador del celular esconde su barra y la pantalla crece, pero la
  escena seguía midiendo `100svh`, lo de antes: quedaba una franja negra, también en la web
  publicada. Ahora el mapa y la foto del mensaje siguen `--sobra` (`100lvh - 100svh`) más
  abajo, y el panel se apoya en lo que se ve (`100dvh`).

La revisión la dio apta y encontró tres detalles, corregidos con su prueba: un gesto largo
saltaba directo a «Llega» (ahora empieza siempre por «Pedís», también si el teléfono se
traba, y cada paso dura al menos entre 1,1 y 1,7 segundos), subir justo
después de cambiar de lado adelantaba un paso, y a 320 px o con la letra del teléfono grande
el pedido salía en tres renglones.

## Para tener en cuenta

- **El largo:** en un celular de 390x844 la landing queda en 10,3 pantallas (la publicada tiene
  10,6); en la compu suma unas dos. `SE_CUENTA` en `Problema.tsx` y `--recorrido` en
  `globals.css` van juntos.
- **Quien baja muy rápido** puede pasar «Llega» sin verlo terminar. Sin frenar el scroll no se
  puede evitar.
- **La barra del navegador no existe en las pruebas:** se la imita, resolviendo `svh` contra una
  pantalla más baja. En un teléfono de verdad hay que mirarlo a mano.
- Las pausas y los márgenes tienen prueba propia en `e2e/landing.spec.ts`, en las seis medidas
  que pidió Julieta.
