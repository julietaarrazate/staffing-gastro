# Ingresar y Crear cuenta: la foto nueva de las comandas (#941)

**Pedido:** Julieta (2026-12-22). La foto vieja de las comandas, de tono
rojizo, no va con las fotos nuevas de la landing.

**Qué cambió:** las pantallas de acceso (`/login`, `/register`, `/recuperar`,
`/restablecer`, `/verificar-email` sin sesión) muestran la mano que elige una
comanda, con flash y sin rojo. Es la foto que Julieta generó para las tarjetas
de la landing, ahora entera: `frontend/public/landing/pase/acceso-comandas.webp`
(1024x1024, 63 KB). Cambian `.acceso-pase-foto` en `frontend/app/globals.css` y
la precarga de `app/login/layout.tsx` y `app/register/layout.tsx`.

**Por qué así:** en la foto vieja los papeles estaban en penumbra; en la nueva
son blancos y con letra grande, igual que el título. Por eso no alcanzaba con
cambiar el archivo:

- **Celular:** la mano va a la derecha del logo y los papeles se apagan a la
  altura del título.
- **Compu:** la foto cubre la tarjeta, con el texto abajo. En «Crear cuenta»
  los tres puntos suben el texto, así que la foto termina antes. Mientras no se
  eligió el rol la tarjeta es baja y la foto se corre a la derecha. Se resuelve
  por el tamaño de la tarjeta (`@container`), no de la pantalla, porque el alto
  lo pone el formulario.

Medido sobre la página sin las letras, de 320 a 1920 px: el blanco da 8,2:1 o
más sobre lo que tiene detrás, y 7,3:1 con la letra del navegador al 150 %.

La revisión (otro agente) encontró que a 1366 px la mano quedaba cortada en
las puntas de los dedos y que, con la letra agrandada, el título de la compu
caía sobre los papeles. Por eso lo que acompaña al texto se mide en rem.

**Queda abierto:** `riel-1.webp` y `riel-2.webp` siguen en `public/`; la
primera la usan las imágenes de `docs/design-system/marca/redes-2026-12/`,
que conservan la foto vieja.
