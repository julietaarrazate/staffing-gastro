# Landing: el inicio con la impresora de comanda (tanda 2 de la crítica)

**Pedido:** Julieta, 2026-12-12. Es la segunda tanda de la crítica de diseño
de la landing; la primera está en
[2026-12-12-landing-critica-tanda-1.md](./2026-12-12-landing-critica-tanda-1.md).
Pidió tres cosas: un inicio nuevo con un solo movimiento, la sección de quien
trabaja antes de los precios con un botón fuerte, y que no quedara el panel
celeste vacío debajo del inicio en el celular. Vio una maqueta antes y eligió
fundir «Pedilo como lo dirías» en el inicio (opción A).

**Qué cambió:**

- **El inicio es una impresora de comanda.** Debajo del título hay cinco
  puestos para tocar (mozo/a, bartender, bachero/a, cocinero/a y barista).
  El que elegís imprime su comanda, con horario y pago de ejemplo, y pone su
  palabra en el título: «Encontrá tu BARTENDER». Debajo del papel, el
  renglón «¿Otro pedido? Escribilo como lo dirías» lo lee
  `lib/pedido-natural.ts`, como antes; si lo escrito nombra uno de los
  cinco puestos, se marca ese botón. Lleva el rótulo «Así se ve en la app».
  El mecanismo sale de la plantilla Outfit Receipt de MotionSites; el
  aspecto es el de la marca, sin código de barras ni bordes en zigzag.
  Archivos: `components/landing/Inicio.tsx` (era `HeroRueda.tsx`) y
  `Comanda.tsx`, que pasó de sección a pieza del inicio.
- **Un solo movimiento.** Se fueron la rueda de doce fotos que giraba
  alrededor del título y la palabra que cambiaba sola. La impresión:
  - el papel sale de la ranura a saltos, como una impresora térmica, en
    0,48 s, y después cae el sello «¡Oído!» en 0,22 s: entera en 0,7 s;
  - no imprime sola: al cargar ya está impresa la de mozo;
  - elegir otro puesto a mitad corta el papel y sale el nuevo, y el mismo
    puesto otra vez no hace nada;
  - el papel tiene el alto reservado, así que imprimir no mueve la página;
    los puestos escritos largos («Encargado/a de salón») van más chicos
    dentro del mismo alto;
  - con «reducir movimiento» cambia sin moverse;
  - sólo se animan `transform` y `opacity` (`.landing-sale`, `landingSale`
    y `landingSello` en `globals.css`).
- **Se fue la sección «Pedilo como lo dirías»** (`#como`), y con ella el
  panel celeste que en el celular quedaba vacío hasta que el scroll llegaba
  a imprimir. Se fueron también la demostración que escribía sola, el título
  con letras que subían y el vaivén del papel.
- **«Quiero trabajar» es el botón fuerte** mientras dure la captación: el
  negro del inicio y el ámbar del cierre. «Necesito personal» queda con
  borde, al lado.
- **«Para trabajar» va antes de los precios.** El orden queda: inicio, mapa,
  para trabajar, precios, preguntas, cierre. La sección toma el mecanismo de
  Global Talent y Talent Collective: tres caras al frente, apoyadas y
  torcidas, y una lista de tres turnos de ejemplo con el pago a la vista,
  con el rótulo. Antes era una sola oferta con foto. Las caras son las fotos
  de prueba de siempre (`docs/design-system/fotos-landing.md`).
- **En escritorio**, desde 1024 px, el inicio va en dos columnas: el texto a
  la izquierda y la impresora a la derecha. Desde 1280 px los cinco puestos
  entran en un renglón.

- **Lo que encontró la revisión adversarial, ya arreglado:**
  - En celulares de 320 a 390 px, el aviso «Decí qué puesto necesitás» y
    los horarios largos del papel empujaban la página unos 20 px. Ahora el
    aviso entra en un renglón reservado y los datos del papel van en 14 px
    hasta 380 px.
  - El renglón para escribir crecía con el texto. Ahora es un campo de un
    renglón, de 44 px de alto.
  - El foco del campo era ámbar, un segundo ámbar en la pantalla. Ahora es
    azul hondo.
  - El tope del papel bajaba a 10 px en celulares angostos. Ahora queda en
    12 px.
  - El botón de cocina imprimía «Cocina». Ahora imprime «Cocinero/a».
  - El aviso para lectores de pantalla pasó a un contenedor que no se
    vuelve a montar.

**Por qué así:**

- **Opción A (fundir) antes que B (dos impresoras).** Con B el mismo gesto
  aparecía dos veces y seguía el panel vacío del celular.
- **Por qué no imprime sola al cargar.** Una animación que arranca sola en el
  inicio pide atención antes de que la persona elija nada, y con la
  impresa de entrada el inicio se entiende sin esperar.
- **Por qué los saltos y la duración.** Los saltos (`steps`) dicen
  «impresora» sin dibujar más; menos de un segundo es lo que pidió Julieta.
- **Por qué el elegido va en azul hondo.** El ámbar de esa pantalla es la
  palabra del título: un solo ámbar.

**Pruebas** (`e2e/landing.spec.ts`):

- La impresora no se anima al cargar.
- Cortar una impresión a mitad deja la última elegida.
- A los 0,9 s no queda nada animándose.
- El inicio y el papel miden lo mismo antes y después de imprimir, también
  con un puesto largo.
- «Para trabajar» va antes de los planes.
- Con «reducir movimiento», elegir un puesto la cambia sin animación.

**Queda abierto:**

- **Los pagos y horarios de ejemplo** de la impresora y de la lista son
  inventados. Julieta puede pasar valores de referencia.
- **El título del cierre** sigue siendo «¿Te falta alguien hoy?», que le
  habla al comercio, sobre el botón ámbar «Quiero trabajar». Queda para que
  Julieta decida.
- **La palabra ámbar del título** (`#b45309` sobre el cielo) mide 2,3:1 en
  celular y 2,7 a 3:1 en escritorio, debajo del 3:1 de texto grande. Ya era
  así con la palabra que cambiaba sola; arreglarlo toca la paleta, que es
  decisión de Julieta.
- **Siete fotos de prueba quedaron sin uso** en `public/landing/` (`mozo1`,
  `mozo2`, `bar1`, `bar2`, `barista2`, `cocina2` y `cocina3`): eran de la
  rueda. No se borran hasta que estén las fotos propias.

## Sin precios en la portada (pedido de Julieta, mismo día)

Julieta pidió no mostrar la carta de precios mientras se junta primero a
quienes trabajan: los planes se anuncian más adelante. Las fechas son del
documento privado de crecimiento; acá no van.

- **`Planes.tsx`** reemplaza a la carta: «Los planes se anuncian pronto»,
  una línea («Abrimos primero para quienes buscan trabajo…») y «Anotarme
  como comercio» → `/register?rol=comercio`. Anotarse es crear la cuenta de
  comercio; no hay una lista de espera aparte.
- **Se borraron `Precios.tsx` y `Reveal.tsx`** con su CSS (carta, platos,
  pizarra, tiza). Para recuperarlos cuando se anuncien los planes:
  `git show 495acc4:frontend/components/landing/Precios.tsx` (y lo mismo
  con `Reveal.tsx` y el bloque «La carta de bodegón» de `globals.css`).
  `planes.ts` (el respaldo de los precios) queda: lo usa
  `lib/plan-elegido.test.ts`.
- **Pregunta nueva:** «¿Cuánto cuesta para un comercio?» → «Los planes se
  anuncian pronto. Si te anotás, te avisamos antes de que empiece a
  cobrarse.»
- **El encabezado en escritorio** muestra «Quiero trabajar» al bajar (antes,
  «Necesito personal»), como pide la decisión del botón fuerte.
- **Los pagos de ejemplo** de la lista de turnos ahora son los de la
  impresora (Bartender $85.000, Mozo/a $70.000, Bachero/a $50.000).
- **`?plan=` sigue andando** en `/register`: la prueba de «Empezar con
  Básico» (`e2e/plan-elegido.spec.ts`) arranca ahora desde ese enlace; la de
  la carta se borró.

**Pruebas:** `e2e/landing.spec.ts` comprueba que no hay `#precios` ni «por
mes», que el botón lleva al alta de comercio, que está la pregunta y que no
se nombran meses.

**Queda abierto (otro PR, con el «sí» de Julieta):** «Mi plan»
(`/subscription`) sigue mostrando precios a un comercio registrado, y
`/historia` (`story/Carta.tsx`) también; su pie apunta a `/#precios`, que ya
no existe.

