import { PREGUNTAS } from "@/components/landing/preguntas";
import { PRECIOS, PUESTOS_LISTA, PUESTOS_PUBLICOS, TODAS_LAS_PAGINAS, type PaginaPublica, type Pregunta } from "@/lib/paginas-publicas";
import { REDES } from "@/lib/redes";
import { SITE_URL } from "@/lib/site";

/**
 * `llms.txt` y `llms-full.txt`: cómo se presenta Oído a los asistentes (GEO).
 * Salen de las mismas fuentes que las páginas (`lib/paginas-publicas.ts`, las
 * preguntas de la portada y `lib/redes.ts`), así que no se desactualizan
 * cuando cambia un texto (2026-12-17; antes `public/llms.txt` iba a mano).
 * Sólo lo que la app hace hoy: sin montos, cantidades ni testimonios.
 */

const url = (ruta: string) => `${SITE_URL}${ruta === "/" ? "/" : ruta}`;
const linea = (t: string) => t.replace(/\s+/g, " ").trim();
const preguntas = (lista: Pregunta[]) => lista.map((p) => `- **${p.pregunta}** ${linea(p.respuesta)}`).join("\n");

/** Las preguntas de la portada y las de precios, sin repetir. */
function preguntasGenerales(): Pregunta[] {
  const vistas = new Set<string>();
  return [...PREGUNTAS, ...PRECIOS.preguntas].filter((p) => !vistas.has(p.pregunta) && vistas.add(p.pregunta));
}

const PRESENTACION = `# Oído

> Oído (oido.com.ar; también «Oído app», @oidoapp en redes) es una plataforma web argentina que conecta locales gastronómicos de la Ciudad de Buenos Aires (CABA) con trabajadores (mozos, bartenders, cocineros, bacheros, baristas y más) para cubrir turnos. Es gratis para quien trabaja y no le cobra comisión por turno al local. Muy pronto en toda la Ciudad de Buenos Aires: ya se puede crear la cuenta y dejar el perfil listo, y Oído avisa cuando arranca cada zona.

Oído es una plataforma de intermediación. No es empleador ni parte de la relación entre el local y el trabajador: cada turno lo acuerdan ellos. El local le paga directo a quien trabaja; Oído no cobra comisión sobre los turnos ni maneja ese dinero. Para quien trabaja es gratis. Durante la beta no se cobra; después va a haber planes mensuales para locales.`;

export function textoLlms(): string {
  const puestos = PUESTOS_PUBLICOS.map((p) => p.etiqueta.toLowerCase()).join(", ");
  const fijas = TODAS_LAS_PAGINAS.filter((p) => !p.ruta.startsWith("/puestos/"));
  return `${PRESENTACION}

## Cómo funciona

- Un local publica un turno: puesto (${puestos}), día, horario y pago.
- Los trabajadores cercanos de ese puesto reciben el aviso y se postulan.
- El local elige a quién quiere y esa persona confirma.
- Si la persona no se presenta, el local lo marca y elige a otra de las postuladas, sin volver a publicar.
- Trabajadores y locales pueden verificarse (identidad; datos fiscales del local), y la otra parte ve esa verificación.

## Para quién

- Locales gastronómicos de la Ciudad de Buenos Aires (bares, restaurantes, cafés) que necesitan cubrir un turno, hoy o programado.
- Personas que trabajan en gastronomía y buscan turnos cerca.

## Dónde y cómo se usa

- Zona: Ciudad Autónoma de Buenos Aires, Argentina. Abre barrio por barrio, a medida que se suma gente para cubrir los turnos.
- Es una aplicación web que se instala desde el navegador, sin tienda de aplicaciones: ${SITE_URL}/
- Idioma: español (Argentina).

## Preguntas frecuentes

${preguntas(preguntasGenerales())}

## Páginas

- [Inicio](${SITE_URL}/): qué es Oído, precios y preguntas frecuentes
${fijas.map((p) => `- [${p.h1}](${url(p.ruta)}): ${p.descripcion}`).join("\n")}
- [Crear cuenta](${SITE_URL}/register)
- [Términos y Condiciones](${SITE_URL}/terminos)
- [Política de Privacidad](${SITE_URL}/privacidad)

## Puestos

Una página por puesto, con tareas, qué suelen pedir los locales y cómo es trabajar por turno ([lista](${url(PUESTOS_LISTA.ruta)})):

${PUESTOS_PUBLICOS.map((p) => `- [${p.pagina.h1}](${url(p.pagina.ruta)}): ${p.queHace}`).join("\n")}

## Contacto

- hola@oido.com.ar
${REDES.map((r) => `- ${r.nombre}: ${r.url}`).join("\n")}

## Optional

- [Texto completo de las páginas públicas](${SITE_URL}/llms-full.txt)
`;
}

function bloque(p: PaginaPublica, extra = ""): string {
  return `## ${p.h1}

URL: ${url(p.ruta)}

${linea(p.resumen)}

${linea(p.bajada)}
${extra}${p.preguntas.length ? `\n### Preguntas frecuentes\n\n${preguntas(p.preguntas)}\n` : ""}`;
}

/** El texto de cada página pública, entero, para un asistente que quiere más que el índice. */
export function textoLlmsCompleto(): string {
  const fijas = TODAS_LAS_PAGINAS.filter((p) => !p.ruta.startsWith("/puestos/")).map((p) => bloque(p));
  const puestos = PUESTOS_PUBLICOS.map((p) =>
    bloque(
      p.pagina,
      `
### Tareas

${p.tareas.map((t) => `- ${t}`).join("\n")}

### Qué suelen pedir los locales

${p.piden.map((t) => `- ${t}`).join("\n")}

### Cómo es el turno

${p.turno}
`,
    ),
  );
  return `${PRESENTACION}

## Preguntas frecuentes

${preguntas(preguntasGenerales())}

${[...fijas, ...puestos].join("\n")}`;
}
