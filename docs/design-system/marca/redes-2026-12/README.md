# Kit de redes y de Google (2026-12-16)

Las imágenes de marca para las redes y para Google, con el logotipo del
diseñador (Juani Obregón, 2026-12-15) y la estética de la landing «Pase».
Las pidió y las eligió Abril; se suben a mano a cada red.

**Criterio:** en lo chico manda el logotipo solo (foto de perfil: blanco
sobre el tomate `#b8321c`); donde hay lugar va el mundo de la landing: negro,
la foto del riel de comandas, la tiza y la raya tomate.

| Archivo | Dónde va | Medida |
|---|---|---|
| `foto-de-perfil.png` | Foto de perfil de Instagram, TikTok y X, logo de la página de LinkedIn y foto de las cuentas de Google | 1080 × 1080 |
| `x-banner.png` | Encabezado del perfil de X | 1500 × 500 |
| `linkedin-banner.png` | Portada de la página de LinkedIn (la izquierda queda libre: ahí va el logo de la página) | 2256 × 382 |
| `instagram-destacado-*.png` | Tapas de las historias destacadas de Instagram (siete) | 1080 × 1920 |
| `google-workspace-logo-tomate-para-fondo-claro.png` | Logo de Google Workspace (admin.google.com → Cuenta → Configuración de la cuenta → Personalización) | 320 × 132, sin fondo |
| `google-workspace-logo-blanco-para-fondo-oscuro.png` | El mismo, en blanco, para fondo oscuro | 320 × 132, sin fondo |

TikTok no tiene banner. La miniatura que aparece al compartir un link no está
acá: la dibuja el sitio (`frontend/lib/og-brand.tsx`).

**Cómo se hicieron:** el logotipo sale de `frontend/public/logo-oido.svg`; las
letras son Archivo y Covered By Your Grace (la tiza de la landing), las dos
libres (SIL OFL); la foto es `frontend/public/landing/pase/riel-1.webp`.
`generar-banners-y-destacados.js` dibuja los banners y los destacados con
Playwright (arriba dice qué necesita). La foto de perfil y los logos de
Workspace son el logotipo centrado sobre el color.

**Foto de perfil (cambiada el 2026-12-17, la eligió Abril):** lienzo de
1080 × 1080, fondo `#b8321c`, el logotipo en blanco (`fill="#ffffff"`)
centrado y de **800 px de ancho**. Hasta el 2026-12-16 medía unos 600: en el
círculo de 40 px de Gmail la letra se leía justo, y por eso se agrandó. Se
dibuja con Playwright, igual que los banners: una página de 1080 × 1080 con
ese fondo y el SVG a 800 px de ancho, centrado, y una captura. Mirada
recortada en círculo a 40, 64 y 110 px: el logotipo entra entero (su punto
más lejano queda al 75 % del radio).

**Queda abierto:** un símbolo del logotipo para tamaños muy chicos (lo tiene
que mandar el diseñador); los nombres de los destacados los propuso la sesión.
