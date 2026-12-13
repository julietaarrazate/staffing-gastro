# Sin pantalla de bienvenida y la miniatura para compartir con la paleta tinta (#845)

**Pedido:** Julieta, 2026-12-13, con una captura del celular: "Hay que corregir
que no aparezca esta parte y preparar la nueva miniatura para compartir". La
parte era la pantalla de bienvenida (el «oído» fileteado sobre el cielo
celeste) que salía una vez por sesión al abrir la web o la app, con la marca
vieja después del cambio de la landing a la paleta «tinta» (ADR-0036).

**Qué cambió:**

- **Sin pantalla de bienvenida**, en la landing y en la app. Se borró
  `frontend/components/SplashScreen.tsx`, su montaje en `app/layout.tsx`, sus
  estilos (`.splash-cielo`, `.splash-ya` en `globals.css`) y `MOTION_BRAND`
  de `lib/motion.ts`, que sólo usaba ella. `skipSplash` de `e2e/mocks.ts`
  queda sin efecto real para no tocar las más de cien pruebas que la llaman.
- **La miniatura al compartir** (`lib/og-brand.tsx`: `/og/oido.jpg` cuadrada
  y `twitter-image` apaisada): el isotipo escrito a mano, crema con el pin
  tomate, sobre azul tinta `#21338c`, y «Personal gastronómico, ya.» en crema
  con el «ya.» subrayado en tomate. El isotipo nuevo es
  `frontend/assets/og/isotipo-tinta.png` (1200 × 795, sin fondo), recortado de
  `docs/design-system/marca/isotipo-tinta-tomate.png`; `lib/og.ts`
  (`OG_ISOTIPO`) y `assets/og/README.md` lo registran. El texto sigue en Inter
  porque satori necesita el archivo TTF.

**Por qué así:** la bienvenida cubría también la comprobación de la sesión
(«Verificando tu sesión…»), pero cada pantalla de la app ya muestra su propia
carga cuando se entra sin pasar por ella (lo que pasaba desde la segunda
visita de cada sesión), así que no hacía falta reemplazarla. El tomate como
letra sobre el azul no se lee, por eso el «ya.» va crema con el subrayado
tomate, como en el título de la landing.

**Queda abierto:** WhatsApp guarda la miniatura vieja de un link un tiempo;
para verla enseguida, compartir `oido.com.ar/?v=2`. El manual de marca en PDF
sigue con la marca anterior.
