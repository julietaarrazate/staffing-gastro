# Landing: el problema, contado con un mensaje que llega (#937)

**Pedido:** Julieta (2026-12-22): el párrafo del problema era muy largo y genérico. Eligió esta opción entre tres y
pidió el efecto de chat de una maqueta anterior.

**Qué cambió:**

- Donde había un párrafo de tres oraciones (36 palabras, #935, de Abril) ahora hay un mensaje y una pregunta: «Viernes,
  20:46», Martín, mozo: «Perdón, hoy no llego», y en tiza «¿Y ahora a quién llamás?».
- Al llegar a la pantalla se arma como un chat: los puntos de «está escribiendo», el mensaje y la pregunta palabra por
  palabra. Dura unos tres segundos, corre una sola vez y nada queda fijo al scroll ni se corre de lugar.
- Sin JavaScript, con «reducir movimiento», o si al cargar ya se ve una parte, está todo desde el principio. Arranca por
  la posición y no por cuánto se ve, así con la letra muy grande tampoco queda escondido (lo encontró la revisión).
- Una idea por pantalla, en celular, tablet y compu (pedido de Julieta al dar el «sí»): el problema, «Pedilo como lo
  dirías» del celular y el cierre ocupan la pantalla entera, con el contenido centrado. Antes medían entre media
  pantalla y 0,8, y asomaba cortado lo de arriba y lo de abajo. Con el celular acostado, la pregunta va en un renglón
  y entra bajo el encabezado.

Archivos: `Problema.tsx`, `Inicio.tsx`, `Cierre.tsx` y `useEnVista.ts` de `frontend/components/landing/pase/`, el bloque
«El problema» de `frontend/app/globals.css` y `frontend/e2e/landing.spec.ts`.

**Por qué así:**

- Ese mensaje lo recibió cualquiera que tenga un bar: se reconoce sin explicarlo. La pregunta queda abierta y la
  contesta lo que sigue: la comanda en el celular y «Personal gastronómico verificado, cerca de tu local».
- El texto sale de la landing anterior (`/historia`, `ActoNoche`), donde el mensaje de Martín ya abría la historia.
- Se descartaron «Lo vieron 43. No contestó nadie» (el grupo de WhatsApp) y «Se te cayó el mozo. A cuatro cuadras hay
  uno libre». La maqueta anterior tenía cinco mensajes: se dejó uno, porque el pedido era acortar.
- El aire sale de medir antiwebslop.com, a pedido de Julieta: su sección del problema ocupa 1 pantalla en celular y 1,2
  en compu; la nuestra, 0,54 y 0,7. Los márgenes a los costados ya coincidían (16 px en celular). Las preguntas quedan
  al alto de su contenido, como hacen ellos.

**Queda abierto:**

- El problema habla sólo del local; quien busca trabajo tiene su lado más abajo.
- Falta mirarlo en un iPhone de verdad: las pruebas corren en Chromium.
