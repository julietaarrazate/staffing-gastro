# La landing en la compu: las secciones van al menú del costado (#858)

**Pedido:** Abril, 2026-12-14. Mirando la landing en la compu: «queda rara esa
barra blanca, queda mejor como menú al costado, como en el celular».

**Qué cambió:**

- `frontend/components/landing/pase/Encabezado.tsx`: en la compu ya no está la
  pastilla blanca del medio con las cuatro secciones. Arriba quedan el «oído»,
  «Ingresar», «Quiero trabajar», «Necesito personal» y el botón del menú, el
  mismo del celular.
- El menú es uno solo. En el celular ocupa la pantalla, como siempre. En la
  compu entra por el costado derecho como un panel de 26 rem; la página queda
  atrás, oscurecida, y tocarla lo cierra (también Esc y el botón).
- Con el menú abierto en la compu, los tres enlaces de arriba se guardan:
  están adentro del panel.
- La sección en la que estás queda marcada adentro del menú (`aria-current`).
- `frontend/e2e/landing.spec.ts`: prueba nueva del panel en la compu; la del
  encabezado llega a «Para trabajar» por el menú.

**Por qué así:**

- **La pastilla blanca era lo único blanco suelto sobre el inicio negro** y
  competía con el título y con el botón tomate.
- **Los dos caminos al alta e «Ingresar» siguen a la vista en la compu:** son
  lo que la landing quiere que se toque; lo que se guardó son los atajos a las
  secciones, que además se recorren bajando.
- **Un panel y no la pantalla entera:** en una pantalla ancha cuatro renglones
  no llenan nada; al costado se parece al celular y deja ver dónde estabas.

**Queda abierto:**

- Verlo en una compu real y en una tablet apaisada (1024 px), que ahora
  comparte el menú de la compu.
