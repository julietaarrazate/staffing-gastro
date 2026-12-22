# Landing: el inicio con fotos propias y la comanda que acompaña al título

**Pedido:** Julieta. Cambiar las cuatro fotos de squareup.com del inicio por fotos nuevas con esa
estética (flash directo, 35 mm, grano), que ella genera con IA, y que la comanda de al lado cambie
junto con el puesto del título.

**Qué cambió:**

- **La comanda acompaña al título (compu y tablet).** Antes el título pasaba a «bartender» y la
  comanda seguía diciendo «Mozo». Ahora, después del primer sello, cada vez que cambia el puesto sube
  el papel viejo (0,3 s), sale el del puesto nuevo (0,85 s) y cae el sello. El pedido de arriba cambia
  con el título. En el celular la comanda va aparte, más abajo, y sigue con el mozo.
- Los días y los pagos de cada pedido son los de `TURNOS`, para que la página no se contradiga.

- **Las fotos.** Salen las cuatro de squareup.com y entran doce propias: seis oficios (el bachero
  suma la suya; antes salía con la del cocinero), una vertical para el celular y una horizontal
  desde 640 px, porque en la compu la vertical recortada dejaba la cara detrás de la comanda.
- **La cara nunca queda detrás del texto.** `.pase-fondo img` corre la foto hasta dejarla debajo del
  título (celular), a su derecha (tablet) o entre el título y la comanda (compu). En los celulares
  bajos, donde el título le tapaba los ojos, la foto crece.
- **Sombra detrás del texto** en vez de apagar toda la foto: el blanco sobre lo que hay debajo da
  6,4 o más con las seis fotos, medido en once pantallas de 320x568 a 1920x1080.

- **La apertura.** Sale el círculo que destapaba la página. Ahora, sobre papel, caen los cinco
  oficios uno sobre otro y la última foto, la del mozo, crece hasta ser la portada (2,1 s). Es la
  misma foto del fondo, recortada: no hay un cambiazo. Julieta la eligió entre tres
  («sí, poné la de las fotos que se apilan»).
- **No hace esperar.** Se ve una vez por visita, no aparece si el link lleva a una sección ni con
  «reducir movimiento», y termina en el acto si la persona baja, toca o usa el teclado. Si las
  fotos no llegan en 2,6 s, se muestra la página.

- **Títulos más finos.** A Julieta no la convencía la letra. Era el peso: Archivo iba en 800 y
  Anti Web Slop usa la suya en 500. Pasan a 500 los títulos de las secciones y a 600 lo grueso de
  las tarjetas. La eligió entre cuatro opciones puestas en la misma pantalla.

- **Las tarjetas y el cierre, con las mismas fotos.** Julieta: el champán y las comandas rojizas no
  iban con la estética nueva. Salen todas las fotos viejas de objetos y entran recortes de las del
  inicio: manos, vasos, la bacha, la barra. Diego y Abril son el mozo y la bartender del inicio.
  Después llegaron seis generadas para esto: comandas, brindis, parrilla, pizza, Lucía con sus
  platos (los platos van en Runner) y Julián con los suyos (van en el segundo Mozo/a). No queda
  ninguna foto anterior en las tarjetas ni en el cierre.
- **La moza con su foto.** «Encontrá tu moza» salía con un varón; ahora sale Lucía. A la vertical se le
  sumó aire arriba (el techo oscuro, espejado) para que en los celulares bajos la cara entre entre
  el título y la bajada.
- **La revisión encontró dos fallas en la apertura, corregidas:** un toque durante la
  apertura apretaba el botón tapado (con el dedo, el clic llega al levantarlo), y al cortarla el
  texto tardaba un segundo en verse (también si se la corta mientras cargan las fotos). El guardián medía la portada en medio de la apertura: ahora
  espera (`pasarApertura` en `e2e/mocks.ts`, para toda prueba que toque algo de «/»).

Técnico: `PEDIDOS` en `frontend/components/landing/pase/datos.ts`, `useCambioDePuesto` en
`Comandera.tsx`, `alCambiar` en `PuestoQueCambia.tsx`, `[data-cambia]` en `globals.css`. La apertura:
`Apertura.tsx`, `aperturaScript.ts` (corre antes de dibujar, para que al recargar no parpadee) y
`estadoApertura.ts` (la comanda y la palabra del título cuentan desde que termina).

**Por qué así:** el nombre de los archivos cambió (`-alta`, `-ancha`) para que nadie siga viendo las
viejas guardadas en el navegador. Las fotos vienen en 1K, que es lo que da la herramienta: en
monitores grandes se ven apenas blandas, y el grano lo disimula.

**Queda abierto:** runner y cajera salen con la de mozo y barista (`FOTO_DEL_PUESTO`). Falta mirarlo en un iPhone.
