# SEO y GEO: contenido propio por puesto, llms.txt generado y limpieza del mapa del sitio (#884)

**Pedido:** Julieta (2026-12-17): auditoría de SEO y GEO de las páginas públicas y, aprobada la
propuesta («sos el experto, lo que convierta»), implementarla sin inventar
datos. Prioridad del momento: captar trabajadores primero, después locales.

**Qué cambió:**

- **Los 20 puestos** (`/puestos/<puesto>`) dejaron de ser la misma plantilla
  con otro nombre: cada uno tiene tareas típicas, qué suelen pedir los locales,
  cómo son sus turnos y una pregunta propia (`DATOS` en
  `frontend/lib/paginas-publicas.ts`). Hablan primero con quien trabaja
  (título «Trabajo de mozo por turno en CABA | Oído», h1 «Mozo por turno en
  CABA», botón principal al alta de trabajador) y después con el local
  (sección «Si tu local necesita…», botón secundario). Enlazan a los otros
  puestos de su grupo y a «Para trabajar» y «Para locales»
  (`frontend/app/puestos/[puesto]/page.tsx`).
- **Respuesta directa arriba de cada página pública** (`resumen`, en
  `PaginaPublica.tsx`): qué es, para quién, dónde (CABA) y cuánto cuesta, en
  una o dos frases citables.
- **Títulos y descripciones** con la búsqueda real y CABA en la portada,
  «Cómo funciona», «Para locales», «Para trabajar», «Buenos Aires» y
  «Puestos»; la descripción de la portada bajó de 213 a menos de 160
  caracteres. Esto reemplaza el título de la portada del 2026-12-11.
- **`/precios`** reorientada a «¿Cuánto cuesta Oído?»: gratis para quien
  trabaja, sin comisión por turno, planes por suscripción a anunciar. Sin
  montos.
- **Enlaces internos:** «Para trabajar» y «Buenos Aires» enlazan a los 20
  puestos; `/puestos` muestra qué hace cada uno.
- **Mapa del sitio** (`frontend/app/sitemap.ts`): sin `/login` ni
  `/register`; las páginas de contenido llevan `lastModified` =
  `CONTENIDO_ACTUALIZADO` (se cambia a mano cuando cambia un texto).
- **`/login` con `noindex, follow`**; `/register` sigue indexable (búsqueda de
  marca) pero fuera del mapa. `/historia` sin canónica (iba junto a
  `noindex`, señales opuestas).
- **`llms.txt` generado** desde las mismas fuentes que las páginas
  (`frontend/lib/llms.ts`, `app/llms.txt/route.ts`): ahora lista los 20
  puestos, las preguntas frecuentes y las redes. Nuevo **`llms-full.txt`** con
  el texto de cada página pública. Se borró `public/llms.txt`.
- **Datos estructurados:** `alternateName` («Oído app», «oidoapp»,
  «oido.com.ar») en `WebSite` y `Organization`, porque «oído» también es el
  órgano; `ItemList` en `/puestos`; el `Service` de cada puesto con
  descripción para el local.

**Por qué así:**

- Una página por puesto para los dos públicos, y no dos páginas por puesto:
  partir 20 páginas en 40 reparte la poca autoridad del sitio.
- Contenido de oficio general, sin sueldos, cantidades ni requisitos legales;
  un test prohíbe cifras en esos textos (salvo «20 puestos»).
- Sin páginas por barrio: Oído todavía no opera en ninguno y serían páginas
  vacías. Sin `Occupation`: Google lo usa con un sueldo estimado que no
  tenemos. El mail de contacto no va en `Organization` (lo prohíbe el test de
  «no inventa»); sí sigue en `llms.txt`.
- Robots: se confirmó que Googlebot, Google-Extended, GPTBot, OAI-SearchBot,
  PerplexityBot y ClaudeBot reciben 200 en el edge de Cloudflare; no se tocó.

**Queda abierto:**

- Medir Core Web Vitals de las páginas públicas (PageSpeed sin cupo ese día).
- `og:image` propia por página (hoy todas comparten la de marca).
- El h1 de la portada se lee «Encontrá tu mozo, bartender… o cocinero mozo»
  (lista accesible + palabra que rota); conviene ocultar la palabra rotativa
  a lectores sin cambiar lo que se ve.
- En `JobPosting` (`/turno/[id]`), confirmar si `directApply: true` vale con
  alta obligatoria.
- Mirar las búsquedas reales en Search Console cuando haya datos y ajustar
  títulos.
