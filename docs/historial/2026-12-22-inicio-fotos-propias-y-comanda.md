# Landing: el inicio con fotos propias y la comanda que acompaña al título (en curso)

**Pedido:** Julieta. Cambiar las cuatro fotos de squareup.com del inicio por fotos nuevas con esa
estética (flash directo, 35 mm, grano), que ella genera con IA, y que la comanda de al lado cambie
junto con el puesto del título.

**Qué cambió:**

- **La comanda acompaña al título (compu y tablet).** Antes el título pasaba a «bartender» y la
  comanda seguía diciendo «Mozo». Ahora, después del primer sello, cada vez que cambia el puesto sube
  el papel viejo (0,3 s), sale el del puesto nuevo (0,85 s) y cae el sello. El pedido de arriba cambia
  con el título. En el celular la comanda va aparte, más abajo, y sigue con el mozo.
- Los días y los pagos de cada pedido son los de `TURNOS`, para que la página no se contradiga.

- **Las fotos.** Salen las cuatro de squareup.com y entran diez propias: cinco oficios (el bachero
  suma la suya; antes salía con la del cocinero), una vertical para el celular y una horizontal
  desde 640 px, porque en la compu la vertical recortada dejaba la cara detrás de la comanda.
- **La cara nunca queda detrás del texto.** `.pase-fondo img` corre la foto hasta dejarla debajo del
  título (celular), a su derecha (tablet) o entre el título y la comanda (compu). En los celulares
  bajos, donde el título le tapaba los ojos, la foto crece.
- **Sombra detrás del texto** en vez de apagar toda la foto: el blanco sobre lo que hay debajo da
  6,4 o más con las cinco fotos, medido en once pantallas de 320x568 a 1920x1080.

Técnico: `PEDIDOS` en `frontend/components/landing/pase/datos.ts`, `useCambioDePuesto` en
`Comandera.tsx`, `alCambiar` en `PuestoQueCambia.tsx`, `[data-cambia]` en `globals.css`.

**Por qué así:** el nombre de los archivos cambió (`-alta`, `-ancha`) para que nadie siga viendo las
viejas guardadas en el navegador. Las fotos vienen en 1K, que es lo que da la herramienta: en
monitores grandes se ven apenas blandas, y el grano lo disimula.

**Queda abierto:** runner, cajera y moza no tienen foto propia y salen con la de mozo, barista y mozo
(`FOTO_DEL_PUESTO`). Julieta puede generar más. Falta mirarlo en un iPhone.
