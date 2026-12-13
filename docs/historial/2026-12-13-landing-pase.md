# La landing pasa a «Pase»: negra, con el título en tiza y la foto del riel (#847)

**Pedido:** Julieta, 2026-12-13 por la noche. Después de la paleta «tinta»
siguió probando aparte quince versiones de la landing y eligió la última:
«pasá la opción 15 a la landing real». Al plan (qué cambia, qué queda, la
azul guardada, las pruebas reescritas) contestó «sí a todo».

**Qué cambió:**

- **En «/» se ve la landing «Pase»** (`frontend/components/landing/pase/`),
  decisión y colores en [ADR-0037](../adr/ADR-0037-landing-pase.md). Es
  negra, con el tomate como único acento. De arriba a abajo:
  - **La apertura:** un círculo que destapa la página al cargar, una vez.
  - **El inicio:** «Encontrá tu mozo» en tiza, con el puesto que cambia y su
    subrayado tomate; la línea de siempre; los dos botones («Necesito
    personal» y «Quiero trabajar») y, debajo, «Abrimos barrio por barrio.
    Creá tu cuenta ahora y te avisamos el día del arranque». Al lado, la
    comandera: el pedido se escribe solo, sale el papel y cae el sello
    «¡Oído!». En el celular la comanda va aparte, más abajo. Detrás, fija y
    apagada, la foto de un riel de comandas.
  - **«Alguien libre, a pocas cuadras»:** el barrio dibujado (manzanas con
    ochava, la plaza, tu bar). Se postulan cuatro; se elige a quien se
    quiera y esa persona viene caminando por las calles mientras bajan las
    cuadras. Si nadie toca, la primera se elige sola. La lista dice
    «Ejemplo».
  - **«Turnos cerca tuyo, cuando quieras»**, sobre el tomate: tres turnos
    con el pago a la vista, también con el rótulo «Ejemplo».
  - **«Precios»**, en dos tarjetas con la misma forma: «Planes para el
    local, sin comisión por turno · Pronto» y «Para quien trabaja · Gratis»,
    cada una con su botón. Sin bajadas.
  - **Preguntas frecuentes:** las mismas siete. Debajo: «¿Te quedó otra
    duda? Escribinos por WhatsApp o a hola@oido.com.ar».
  - **El cierre** («¿Te falta alguien hoy?») y **el pie**, centrado: el
    isotipo, «© 2026 Oído / Personal gastronómico en Buenos Aires», las
    cuatro redes con el ícono real de cada una y, al final, Compartir,
    Términos y Privacidad.
- **El encabezado** queda fijo y toma el color de la sección que tiene
  debajo. «Ingresar» está siempre: a la vista en la compu, arriba de todo
  en el celular y dentro del menú. Sobre la franja tomate el botón lleno
  pasa a ser «Quiero trabajar».
- **La landing azul queda guardada**, sin tocar (`LandingCorta.tsx` y sus
  piezas). Cuál se ve lo dice una línea, `components/landing/vigente.ts`.
- **Lo que no cambió:** el título y la descripción para Google, los datos
  estructurados, los enlaces de alta, los pasos para instalar la app,
  «Compartir», las direcciones `/#trabajar`, `/#precios`, `/#preguntas` y
  `/#instalar`, la espera «Abriendo tu cuenta…» y `/historia`.
- **`frontend/e2e/landing.spec.ts`** describe ahora esta landing. Se
  reescribieron las pruebas que miraban piezas de la azul (la carta con la
  pizarra, las tres caras, el campo del pedido, el isotipo en tinta) y se
  sumaron las del menú del celular, la comanda que se imprime, el plano
  donde se elige, el contacto y la página sin JavaScript. Ninguna se
  salteó.
- **Medido con la app compilada, en la sesión:** el salto de la página al
  cargar (CLS) da 0,01 en la compu y 0,02 en el celular, y 0,05 en el
  celular después de recorrerla entera; lo aceptable es hasta 0,1.
- Docs al día: `docs/STATUS.md`, `docs/reference/MAPA_DEL_CODIGO.md`,
  `docs/design-system/marca-hoy.md`, `docs/design-system/typography.md` y
  una nota en ADR-0036.

**Por qué así:**

- **Una línea y no una condición para elegir la landing:** con una
  condición las dos entrarían en la página y las letras de la que no se ve
  se precargarían igual. Así la azul no se descarga.
- **El celular y la compu comparten el HTML:** en las pruebas el inicio
  elegía el armado con JavaScript; acá lo decide el CSS, para que el
  servidor mande la página entera y no salte al cargar.
- **Nada queda escondido esperando el scroll:** las entradas suaves usan el
  `Reveal` de siempre, que sólo esconde lo que está debajo de la pantalla
  después de cargar. Sin JavaScript, o con «reducir movimiento», se ve
  todo; el telón de la apertura se va solo a los 3 segundos si el
  navegador no arranca, y no frena los toques.
- **Las preguntas siguen con `<details>`**, que se abre sin JavaScript; en
  las pruebas eran botones.
- **Las direcciones de las secciones son las de siempre** (`#como`,
  `#trabajar`), no las de las pruebas, para no romper links de afuera.
- **La foto del fondo** son dos cuadros de la misma escena generados para
  la landing, sin personas ni marcas (`public/landing/pase/`).
- **El WhatsApp** es el número que dio Julieta el 2026-12-13 (11 7299-5804);
  el mail es el de Términos y Privacidad.

**Queda abierto:**

- **El campo para escribir un pedido** («dos bartenders el sábado…») no
  está en esta landing: la comanda es un ejemplo que se mira. Sigue en la
  azul guardada, con `lib/pedido-natural.ts`. Si se lo extraña, se puede
  traer.
- **La app sigue celeste** y la landing es negra: son dos marcas hasta que
  se decida. El ícono y la miniatura para compartir ya son tomate (#846).
- **La crítica de la landing del 2026-12-12** (tanda 2, PR #835) hablaba de
  la azul; si se retoma hay que mirar qué sigue valiendo.
- La revisión de Hallmark dejó dos avisos sin tocar, a propósito: el alto
  de los renglones de las preguntas y el plano dibujado.
