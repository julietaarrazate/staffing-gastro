# El ícono de la app y la miniatura para compartir, en blanco sobre tomate (#846)

**Pedido:** Julieta, 2026-12-13 por la tarde, después de comparar cinco
combinaciones de color para el ícono de la app en las landings de prueba:
"fondo tomate, el más oscuro, y la letra blanca. Eso me gustaría mergearlo y
tenerlo ya con la miniatura para compartir también en WhatsApp o en redes con
el nuevo color".

**Qué cambió:**

- **El ícono de la app instalada** (pantalla de inicio en Android y iPhone y
  pestaña del navegador): la misma palabra «oído» escrita a mano, en el mismo
  lugar y tamaño que a la mañana, ahora **blanca sobre tomate** `#b8321c` (el
  tomate de los botones de la landing). El pin de la «í» también va blanco:
  tomate sobre tomate no se ve. `frontend/scripts/build-icono-app.py` toma la
  forma de la transparencia de `frontend/assets/og/isotipo-tinta.png` y la
  pinta; reescribe `icon-192.png`, `icon-512.png`, `apple-icon.png`,
  `icon-maskable-512.png` y `favicon.ico` en `frontend/public/`.
- **`frontend/app/manifest.ts`:** `background_color` al mismo tomate, para que
  la pantalla de arranque de Android no muestre un cuadrado de otro color.
  Android usa ese color también en su barra de abajo con la app abierta: pasa
  de azul a tomate. `theme_color` sigue en blanco.
- **La miniatura al compartir** (`frontend/lib/og-brand.tsx`: `/og/oido.jpg`
  cuadrada y `twitter-image` apaisada): fondo tomate, el isotipo en blanco
  (`frontend/assets/og/isotipo-blanco.png`, nuevo, lo escribe el mismo guion)
  y «Personal gastronómico, ya.» en blanco con el «ya.» subrayado en blanco.
- Docs al día: `docs/design-system/marca-hoy.md`,
  `docs/reference/MAPA_DEL_CODIGO.md`, `frontend/assets/og/README.md` y el
  ítem del ícono en `docs/STATUS.md`, que seguía describiendo el de noviembre.

**Por qué así:** de las cinco combinaciones probadas (negro, azul noche,
crema, cielo y tomate), el tomate es la única cuyo cuadrado se distingue en la
pantalla de inicio tanto en modo claro como en oscuro; el azul tinta de la
mañana se perdía sobre fondo oscuro. Se usa el tomate de botón y no el tomate
vivo `#d63b22` porque con el blanco da 5,98:1 contra 4,66:1, y la palabra se
lee mejor en los tamaños chicos. Se pinta desde la transparencia del isotipo
ya recortado en lugar de recortar otra vez el original, así el ícono y la
miniatura salen de la misma forma.

**Queda igual:** la app por dentro, la landing y los mails.

**Queda abierto:** WhatsApp guarda la miniatura vieja de un link un tiempo;
para verla enseguida, compartir `oido.com.ar/?v=3`. Un teléfono que ya tiene
la app instalada puede tardar en mostrar el ícono nuevo, o pedir reinstalarla.
El manual de marca en PDF sigue con la marca anterior.
