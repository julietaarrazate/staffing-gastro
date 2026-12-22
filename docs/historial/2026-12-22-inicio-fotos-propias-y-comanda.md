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

Técnico: `PEDIDOS` en `frontend/components/landing/pase/datos.ts`, `useCambioDePuesto` en
`Comandera.tsx`, `alCambiar` en `PuestoQueCambia.tsx`, `[data-cambia]` en `globals.css`.

**Queda abierto:** las fotos. Cada oficio lleva dos, vertical para el celular y horizontal para la
compu, porque en la compu la vertical recortada deja la cara detrás de la comanda.
