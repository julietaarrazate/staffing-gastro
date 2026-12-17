# SEO y GEO de las páginas públicas: dos textos, `Service` por puesto y el diagnóstico de Search Console (#865)

**Pedido:** Abril, a partir del mail de Julieta del 15-12 («Páginas públicas de Oído: lo
último y dos correcciones»): dos correcciones de texto, revisar por qué Search Console
marca páginas sin indexar (avisos del 29-11 y el 3-12) y ver qué falta para que los
asistentes (ChatGPT, Gemini, Perplexity, AI Overviews) citen bien a Oído.

**Qué cambió:**

- «¿Funciona fuera de CABA?» (`/buenos-aires`) responde «Por ahora, en la Ciudad de Buenos
  Aires.» en vez de «Todavía no.».
- «¿Ya funciona?» es la primera pregunta de `/como-funciona` y `/para-comercios`, con la
  misma respuesta que en la portada. El texto quedó escrito una sola vez
  (`PREGUNTA_YA_FUNCIONA`, `frontend/components/landing/preguntas.ts`).
- Cada una de las 20 páginas de puesto suma un `Service` a sus datos estructurados
  (`servicioDePuesto`, `frontend/lib/paginas-publicas.ts`): el puesto, la zona (CABA), a
  quién le sirve (locales gastronómicos) y Oído como proveedor. La `Organization` de la
  portada tiene ahora un `@id` fijo (`ORGANIZACION_ID`, `frontend/lib/seo.ts`) y el
  `Service` y el `WebSite` apuntan a él. `PaginaPublica` acepta `datosExtra`.

**Diagnóstico (sin cambios de código):** probado contra producción el 15-12.

- Las 31 direcciones del mapa del sitio responden 200, con canónica propia en `www` y sin
  `noindex`; de los 79 enlaces internos que salen de ellas, ninguno roto.
- Los motivos de Search Console son los esperados: «Página con redirección» (sin `www`,
  `http` y barra final llevan a `https://www.oido.com.ar/...`), «Alternativa con canónica
  adecuada» (`/register?rol=`, `/login?next=`, `/?utm_`), «Bloqueada por robots.txt» (las
  pantallas con sesión y `/recuperar`), 404 (turnos cerrados y direcciones que no existen).
  «Duplicada sin canónica» es de antes del 26-11, cuando varias pantallas de la app no
  estaban en `robots.txt` y servían la misma cáscara.
- Google tenía 5 páginas porque leyó el mapa del sitio el 12-12, antes de las páginas
  nuevas (14-12).
- `robots.txt` no bloquea a ningún crawler de IA y el borde les responde 200 (probado con
  los nombres de GPTBot, OAI-SearchBot, PerplexityBot, ClaudeBot y Google-Extended).
  `/llms.txt` ya existía y está al día.

**Por qué así:** `JobPosting` en las páginas de puesto se descartó: Google lo admite sólo
para una vacante real, y ya sale en cada `/turno/<id>` abierto; una oferta inventada
arriesga una sanción. `Service` describe lo que la página ofrece sin presentar a Oído como
agencia ni empleador (hay una prueba que lo controla). No se tocaron `robots.txt`, el mapa
del sitio, las canónicas ni `llms.txt`: están bien.

**Queda abierto (fuera del repo, lo hacen Julieta o Abril):** volver a enviar el mapa del
sitio en Search Console y pedir la indexación de las páginas principales después del
merge; mirar en Cloudflare que «Block AI bots» esté apagado; DMARC sigue en `p=none` sin
dirección de reportes (DNS); verificar el Perfil de Empresa de Google. Menor:
`api.oido.com.ar/` responde 404 y Google la tiene anotada; es inofensivo, y se puede sumar
una cabecera «no indexar» en el backend en otro PR.

## Segunda parte (2026-12-17): los textos con tono profesional

**Pedido:** Abril pasó una versión editorial de todos los textos públicos: las seis páginas, el
molde de las 20 páginas de puesto con una bajada nueva para cada uno, y las preguntas de la
portada. Tono más profesional («establecimiento», «profesional», «búsqueda»).

**Qué cambió:** los textos de `frontend/lib/paginas-publicas.ts`, los cuerpos de
`frontend/app/{como-funciona,para-comercios,para-trabajar,precios,buenos-aires,puestos}/page.tsx`
y del molde `app/puestos/[puesto]/page.tsx`, y las preguntas de la portada
(`components/landing/preguntas.ts`). «¿Ya funciona?» pasa a «¿Oído ya está disponible?», con la
respuesta nueva, en la portada, Cómo funciona y Para locales. Cada puesto lleva `buscar` (el plural:
«mozos», «personal de eventos», «sushiman») para el título, el `h1` y el botón; el grupo «Otros»
pasa a «Otros servicios».

**La regla de las palabras (Abril, 2026-12-17):** el local sí «contrata», y se puede aclarar que
Oído no es una agencia de empleo; lo que nunca va es Oído contratando o mandando gente. La prueba
de `paginas-publicas.test.ts` se ajustó a eso (antes rechazaba cualquier «contrat» o «empleo»).

**Ajustes sobre la versión de Abril:** cinco descripciones para Google pasaban los 160
caracteres y se acortaron; «zonas» pasa a «zona» (el perfil tiene una sola); «Te notificaremos
cuando comience la operación en tu zona» pierde «en tu zona» (hoy se avisa el arranque, no barrio
por barrio); «postuláte» → «postulate»; «aplicación web progresiva (PWA)» → «aplicación web». En
la portada, la respuesta de cómo instalar sigue mostrando los pasos de `InstalarPasos`; el texto
nuevo es el que leen los buscadores.

**Queda abierto:** los títulos largos en la letra de tiza ocupan cinco o seis renglones en el
celular (Para locales; el puesto de maestranza y limpieza).
