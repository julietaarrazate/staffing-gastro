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

Archivos: `frontend/components/landing/pase/{Problema.tsx,useEnVista.ts}`, el bloque «El problema» de `frontend/app/globals.css` y
`frontend/e2e/landing.spec.ts`.

**Por qué así:**

- Ese mensaje lo recibió cualquiera que tenga un bar: se reconoce sin explicarlo. La pregunta queda abierta y la
  contesta lo que sigue: la comanda en el celular y «Personal gastronómico verificado, cerca de tu local».
- El texto sale de la landing anterior (`/historia`, `ActoNoche`), donde el mensaje de Martín ya abría la historia.
- Se descartaron «Lo vieron 43. No contestó nadie» (el grupo de WhatsApp) y «Se te cayó el mozo. A cuatro cuadras hay
  uno libre». La maqueta anterior tenía cinco mensajes: se dejó uno, porque el pedido era acortar.

**Queda abierto:**

- El problema habla sólo del local; quien busca trabajo tiene su lado más abajo.
- Falta mirarlo en un iPhone de verdad: las pruebas corren en Chromium.
