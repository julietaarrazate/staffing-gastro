# El ícono de la app instalada, con el isotipo nuevo

**Pedido:** Julieta, 2026-12-13. Mandó el isotipo nuevo («oído» escrito a
mano en crema sobre azul tinta, con un pin tomate en lugar del punto de la
«í», de unas landings de prueba de Duet) y pidió usarlo para la miniatura de
la app: "que se lea oído en el medio", entrando y centrado como el de antes.

**Qué cambió:**

- `frontend/scripts/build-icono-app.py` (nuevo, con Pillow) recorta la
  palabra del original (`docs/design-system/marca/isotipo-tinta-tomate.png`) y
  la pone sobre el mismo azul con **el cuerpo de las letras en el medio** (no
  la caja entera: el palo de la «d» y el pin tiraban la palabra para abajo;
  Julieta: "centrado como el anterior"), y bajada un 4 % del lado para
  compensar el palo de la «d» y el pin (Julieta eligió esa altura entre
  cuatro). `icon-192.png`, `icon-512.png` y `apple-icon.png` con la palabra al
  84 % del ancho; `icon-maskable-512.png` al 73 %, para que el recorte redondo
  de Android no la corte; `favicon.ico` de 16, 32 y 48 px.
- `frontend/app/manifest.ts`: `background_color` al azul tinta `#14268a`, para
  que la pantalla de arranque de Android no muestre un cuadrado de otro color.
  Android usa ese color también en su barra de abajo con la app abierta.
- `docs/design-system/marca-hoy.md`: el ícono nuevo y que `build-icons.mjs` ya
  no se corre para esos cinco archivos.

**Queda igual:** la app por dentro, la landing y los mails. Si el isotipo
pasa también al inicio de la landing o cambia algún color grande, se decide
aparte.
