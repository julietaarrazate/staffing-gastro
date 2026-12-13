# Las redes de Oído en el pie de la portada

**Pedido:** Julieta, 2026-12-13: sumar botones de las redes al pie, ahora
que Oído tiene Instagram, TikTok, X y LinkedIn (todas «oidoapp»).

**Qué cambió:** debajo del © y de «Personal gastronómico en Buenos Aires»
hay una fila con los cuatro íconos de las redes, chicos, de un solo color
(azul hondo) y sin texto. Cada uno abre su red en otra pestaña.

- `frontend/lib/redes.ts` (nuevo): la lista de redes con su dirección.
  La usan `sameAs` de `lib/seo.ts` y el pie, así no hay dos listas.
- `frontend/components/landing/iconos.tsx`: `InstagramIcon`, `TikTokIcon`,
  `XIcon` y `LinkedInIcon`, con el mismo trazo recto que los demás
  íconos de la portada.
- `frontend/components/landing/LandingFooter.tsx` y `app/globals.css`
  (`.landing-pie-redes`): la fila.
- `e2e/landing.spec.ts`: cuatro links, con su nombre para el lector de
  pantalla, su dirección, otra pestaña y 44 px para el dedo.

**Por qué así:** el pie quedó en «sólo lo legal» el 2026-11-18 para no
recargarlo. Los íconos van sin texto y en el mismo color del pie para no
competir con el «oído» fileteado; los logos de color de cada red se
descartaron por eso. `rel="me"` indica que la cuenta es de este sitio.

**Queda abierto:** nada.
