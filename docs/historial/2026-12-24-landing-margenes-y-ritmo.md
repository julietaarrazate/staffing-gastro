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
| El mapa, fijo | 0,1 | 1,6 |
| En total, con la pantalla en la que se ve | 2,8 | 5,35 |

- **La pregunta** entra entera (antes, palabra por palabra) y se queda hasta que la tapa el
  mapa. Antes se borraba y quedaba un hueco negro.
- **Pedís, Elegís y Llega** se cuentan solos al abrirse el mapa, de corrido, en unos once
  segundos (antes 18): 3,4 para leer el pedido, 4,9 para mirar a los tres y elegir, y 3 para ver
  llegar (antes 9). El scroll no los apura ni los hace retroceder.
- **Quien toca, manda:** si alguien eligió a Diego, ni el scroll ni el tiempo lo cambian. Con el
  foco del teclado adentro del mapa, la historia espera.
- **Al cambiar de lado** se cuentan los tres otra vez.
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
saltaba directo a «Llega», subir justo después de cambiar de lado adelantaba un paso, y a
320 px o con la letra del teléfono grande el pedido salía en tres renglones.

## Después de verlo en la PC y otra vez en el celular (Julieta, el mismo día)

- **La comanda del inicio, sin título.** «Pedilo como lo dirías» no estaba alineado con nada y
  sobraba: el pedido se escribe y sale impreso, se explica solo. El pedido tiene ahora el ancho
  del papel y el mismo margen adentro, así su texto empieza donde empieza el de la comanda. Los
  ocho pedidos van en dos renglones: lo que se busca y lo que se paga.
- **De comercio a trabajador, las tarjetas vuelven.** Iban las catorce en fila, y los turnos ya
  entraban por la derecha cuando la frase todavía hablaba del local. Ahora se van todas las del
  primer lado hacia la izquierda, cambian la frase y el color con la pantalla sola, y las del
  otro vuelven de izquierda a derecha. Nunca se ven juntas. En la compu la fila avanza un poco
  más por cada píxel, para que el recorrido casi no se alargue.
- **El mapa «no puede ir como flash».** Duraba unos siete segundos y bajar lo apuraba a menos de
  cinco. Se sacó el apuro: el scroll abre y cierra el mapa, nada más. Queda fijo 1,6 pantallas
  para que siga a la vista mientras se cuenta.

La revisión encontró que, con el paso nuevo, en una tablet acostada (1024x820) los botones del
final pisaban 42 px de la última tarjeta. Corregido: `--cola` llega ahora hasta 1279 px de ancho,
y la prueba mide también 1024x820 y 1024x768.

## La comanda, en papel arrugado (Julieta, el mismo día)

Probó en su PC una comanda dibujada en WebGL que salía, recibía el «¡Oído!» y se hacía un bollo.
Se quedó con la mitad: «me gusta hasta el punto donde queda como un poco arrugado, sin el bollo,
porque no aporta nada al mensaje». La textura sí, porque da realismo.

- **Sin bollo no hace falta el motor:** el papel es una imagen con su luz, su sombra y su orilla
  (`papel-corto.webp` y `papel-largo.webp`, 7 y 10 KB, sacadas de aquel dibujo) y lo impreso es
  texto. Al cambiar de oficio vuelve lo de siempre: el papel viejo sube y sale el nuevo, y cada
  oficio dura lo mismo que antes.
- **Lo impreso cambió:** el oficio bien grande, las horas y lo que se paga. En la compu con lugar
  va la hoja larga, con las horas gigantes; en tablet o en una ventana baja, la corta. En el
  celular sigue sin comanda.
- **Los dos botones miden lo mismo.** «Quiero trabajar» quedaba más corto que «Necesito
  personal», también en la web publicada. Ahora los dos tienen el mismo ancho mínimo
  (`Botones.tsx`), en el inicio, en las tarjetas y en el cierre.

La revisión encontró que en ventanas de entre 664 y 707 px de alto el sello pisaba lo que se paga:
la hoja larga entra recién desde 45rem (720 px), y la prueba mide los dos lados de ese corte.

## Para tener en cuenta


- **El largo:** en un celular de 390x844 la landing queda en 12,4 pantallas (la publicada tiene
  10,6), y en una compu de 1536x730, en 14,1 (11,3). `SE_CUENTA` en `Problema.tsx` y
  `--recorrido` en `globals.css` van juntos; en las tarjetas, `HUECO` en `Pasada.tsx` y su
  `--recorrido`.
- **Quien baja muy rápido** puede pasar «Llega» sin verlo terminar. Sin frenar el scroll no se
  puede evitar.
- **La barra del navegador no existe en las pruebas:** se la imita, resolviendo `svh` contra una
  pantalla más baja. En un teléfono de verdad hay que mirarlo a mano.
- Las pausas y los márgenes tienen prueba propia en `e2e/landing.spec.ts`, en las seis medidas
  que pidió Julieta.
