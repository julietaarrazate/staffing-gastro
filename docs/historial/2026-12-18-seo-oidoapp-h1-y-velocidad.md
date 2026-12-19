# SEO y GEO: «Oído app» en el título y en llms.txt, h1 de la portada, `directApply` y velocidad medida

**Pedido:** Julieta (2026-12-18): hacer los pendientes de código de SEO y GEO que quedaron
después del #884.

**Qué cambió:**

- *Título de la portada* (`app/page.tsx`): «Oído app: personal gastronómico y trabajo por
  turno en CABA» (59 caracteres). Las redes son @oidoapp y «Oído» solo, para Google, es el
  órgano: con «app» la búsqueda de la marca («oido app») lleva al sitio. Las demás páginas
  no llevan «app»: ahí se busca el puesto, no la marca.
- *`llms.txt` y `llms-full.txt`* (`lib/llms.ts`): la presentación dice «Oído (oido.com.ar;
  también «Oído app», @oidoapp en redes)».
- *h1 de la portada* (`components/landing/pase/PuestoQueCambia.tsx`): el texto del título
  era «Encontrá tu mozo, bartender, bachero, barista o cocinero mozo», porque la copia
  invisible que le da el ancho a la palabra que rota era texto real. Ahora esa copia se
  dibuja por CSS (`.pase-mezcla-ancho`); se ve igual y el texto queda con la lista una vez.
  Test nuevo en `e2e/landing.spec.ts`.
- *`directApply` del `JobPosting`* (`lib/seo.ts`): queda en `true`. Las pautas de Google
  sólo lo descartan si hay que iniciar sesión o dar los datos más de una vez; en Oído se
  crea la cuenta una vez y se postula en el sitio. Comentario en el código.

**Por qué así:** los textos alternativos de las fotos de la landing no hacían falta: en la
portada sólo quedan las dos fotos de fondo, que son decorativas (`alt=""` es lo correcto);
las otras son de `/historia`, que no se indexa. «@oidoapp» no va escrito en el pie, ni
visible ni oculto (Julieta: no queda lindo, y para eso están los botones de las redes): los
enlaces a las cuentas @oidoapp, el `alternateName` de los datos estructurados y `llms.txt`
ya unen ese nombre con el sitio.

**Velocidad (Lighthouse 12, celular simulado, producción, 2026-12-18, medido desde la
nube):** portada 49/100 (LCP 5,0 s, bloqueo 1,5 s, CLS 0,006); `/para-trabajar` 81/100
(LCP 3,7 s, bloqueo 0,3 s); `/puestos/mozo` 62/100 (LCP 3,9 s, bloqueo 1,2 s). En las tres
el elemento más grande es el h1. Lo que más pesa en la portada es el JavaScript (cerca de
160 KiB sin usar según Lighthouse). No es un arreglo chico: queda en `docs/STATUS.md`.

**Queda abierto:** la velocidad de la portada y una imagen para compartir por página.
