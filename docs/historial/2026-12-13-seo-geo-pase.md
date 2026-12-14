# SEO y GEO al día con la landing «Pase», y la regla de diseño aclarada (#851)

**Pedido:** Julieta, 2026-12-13, en `docs/STATUS.md` (#849): revisar lo que
quedó desactualizado con la landing «Pase»; lo hace Abril. Abril, el mismo
día, sobre `llms.txt`: «podría ser muy pronto en todo CABA».

**Qué cambió:**

- **La barra del celular sale negra desde el servidor.** `app/page.tsx`
  declara el `themeColor` de la landing (`BARRA_DEL_CELULAR`, que exporta
  `components/landing/vigente.ts`). Antes el servidor mandaba la barra blanca
  del resto de la app y la landing la pintaba de negro recién al cargar el
  JavaScript: en el celular se veía blanca sobre la página negra.
- **`public/llms.txt`:** decía «Funciona en la Ciudad de Buenos Aires». Ahora
  dice lo mismo que la landing, en positivo: «Muy pronto en toda la Ciudad
  de Buenos Aires», que ya se puede crear la cuenta y que abre barrio por
  barrio.
- **Descripción general del sitio** (`app/layout.tsx`, la que heredan las
  páginas sin descripción propia): prometía «en minutos tenés candidatos
  rankeados por cercanía y reputación». Ahora arranca con la línea de la
  landing, «Personal gastronómico por turno en Buenos Aires», y sigue con lo
  que dice la descripción de la portada.
- **`CLAUDE.md`, regla de diseño:** aclara que celeste, blanco y un solo
  ámbar valen para la app, y que la landing «/» va negra con tomate y tiza
  (ADR-0037).
- **`e2e/seo.spec.ts`:** pruebas nuevas para la barra en el HTML del
  servidor, el logo y las redes de `Organization`, la descripción general y
  el texto nuevo de `llms.txt`.

**Lo que se revisó y no hizo falta tocar:**

- El título y la descripción de la portada ya nombran lo que se pide y dicen
  «Abrimos barrio por barrio en la Ciudad de Buenos Aires».
- El logo de los datos estructurados es `/icon-512.png`, que desde el #846
  es el ícono tomate.
- Las preguntas frecuentes y las redes de los datos estructurados salen de
  las mismas listas que usa la landing (`preguntas.ts`, `lib/redes.ts`).

**Por qué así:** el color de la barra vive al lado de la línea que elige la
landing (`vigente.ts`), para que al volver a la azul se cambien juntos.

**Queda abierto:** los banners y portadas para redes con el estilo «Pase»
(punto 2 del pedido): son imágenes, van en `catalogo-motionsites`.
