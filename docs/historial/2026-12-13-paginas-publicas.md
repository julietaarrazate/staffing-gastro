# Páginas públicas para buscadores

**Pedido:** Julieta, 2026-12-11 (etapa 6, «Cómo se ve Oído en Google»): que
el sitio tenga secciones claras, cada una con su título y su descripción,
para que Google pueda mostrar enlaces debajo del resultado de Oído. Textos
aprobados por Julieta el 2026-12-13.

**Qué cambió:**
- Páginas nuevas, armadas al compilar: `/como-funciona`, `/para-comercios`,
  `/para-trabajar`, `/precios` (sin montos, como la portada), `/buenos-aires`,
  `/puestos` y una por cada uno de los 20 puestos (`/puestos/mozo`,
  `/puestos/bachero`…; un puesto que no está da 404).
- Cada una con título propio (sin la plantilla « — Oído»), descripción,
  canónica, vista previa, botón al alta con el rol que corresponde,
  preguntas frecuentes (también como `FAQPage`), migas (`BreadcrumbList`) y
  enlaces a las demás.
- `lib/paginas-publicas.ts`: todos los textos y los puestos en un lugar; las
  páginas, el mapa del sitio, `llms.txt`, el pie y las pruebas leen de ahí.
- `components/publicas/PaginaPublica.tsx`: la cáscara, con el diseño de
  `/terminos` (dirección suave). En la compu la hoja no sube sobre el
  encabezado (`.publica-hoja` en `globals.css`).
- Pie de la portada: una fila con Cómo funciona, Para locales, Para trabajar,
  Precios, Puestos y Buenos Aires, arriba de lo legal.
- `app/sitemap.ts` y `public/llms.txt` suman las páginas.
- `components/PaginaAviso.tsx` exporta las clases de sus botones para
  reusarlas.

**Por qué así:** los textos dicen sólo lo que la app hace hoy; Oído conecta,
no es agencia ni empleador, y no hay montos de planes. La prueba
`lib/paginas-publicas.test.ts` lo controla junto con el largo de títulos y
descripciones. Donde se habla de la zona, dice lo mismo que la portada:
abrimos barrio por barrio en la Ciudad de Buenos Aires.

**Pruebas:** `lib/paginas-publicas.test.ts` (9) y
`e2e/paginas-publicas.spec.ts` (33: título, descripción, canónica, h1 y
botón de cada página, datos estructurados, 404, enlaces, pie, sin scroll a
390 px en los dos temas).

**Actualización del 2026-12-15 (pedido: Julieta):** la rama se puso al día con
`main`, que trajo la estética «Pase» del adentro (ADR-0039); las páginas la
toman solas. En la compu, encabezado y hoja pasan a una columna centrada de
52rem, y en la versión clara la hoja es una tarjeta blanca con filete (antes el
papel era del mismo gris que el fondo y el texto quedaba en media pantalla).
Regla en `globals.css`, bloque de `.publica-hoja`. Se sube por un PR nuevo
desde la rama de la sesión, que reemplaza al #840.

**Queda abierto:** Julieta manda de nuevo el mapa del sitio y pide la
indexación de la portada en Search Console.
