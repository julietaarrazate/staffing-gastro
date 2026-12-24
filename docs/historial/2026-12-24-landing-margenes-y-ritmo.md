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
- **Pedís, Elegís y Llega** los trae el scroll: 0,45, 0,5 y 0,65 pantallas. Cada uno se anima
  solo en uno o dos segundos; quien viene llega en 2 (antes 9). Subiendo vuelve el anterior.
- **Quien toca, manda:** si alguien eligió a Diego, bajar no lo devuelve a «Elegís» ni trae a
  Lucía. Con el foco del teclado adentro del mapa, el scroll no cambia nada.
- **Al cambiar de lado** se cuentan los tres de corrido, en unos siete segundos: si no, en el
  último paso se vería sólo «Vas». Si alguien sube en el medio, se corta en el paso que trae
  el scroll (lo encontró la revisión: seguía solo hasta «Llega»).
- **Una inercia corta** entre el scroll y la escena: es `acercar()`, la del cierre. Los saltos
  del teclado van directos.
- Mientras se lee la pregunta, las fotos se acomodan apenas adentro de su marco (de 1,08 a 1).

## Para tener en cuenta

- **La landing es más larga:** 2,55 pantallas. Si en el uso se hace larga, lo primero para
  acortar es el mapa (`SE_CUENTA` en `Problema.tsx`, y con él `--recorrido` en `globals.css`:
  van juntos).
- **Quien baja muy rápido** puede pasar «Llega» sin verlo terminar. Sin frenar el scroll no se
  puede evitar; por eso es el paso más largo.
- Las pausas y los márgenes tienen prueba propia en `e2e/landing.spec.ts`, en las seis medidas
  que pidió Julieta.
