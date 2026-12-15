import type { Metadata } from "next";
import { PREGUNTA_YA_FUNCIONA } from "@/components/landing/preguntas";
import { OG_COMUN } from "@/lib/og";
import { ORGANIZACION_ID } from "@/lib/seo";
import { SITE_URL } from "@/lib/site";
import type { WorkerSkill } from "@/lib/types";
import { WORKER_SKILLS } from "@/lib/types";

/**
 * El contenido de las páginas públicas de Oído (2026-12-13, textos aprobados
 * por Julieta): cómo funciona, para locales, para trabajar, precios, Buenos
 * Aires, la lista de puestos y una página por puesto. Una sola fuente para las
 * páginas (`app/<ruta>/page.tsx`), el mapa del sitio y las pruebas.
 *
 * Reglas de los textos: dicen sólo lo que la app hace hoy
 * (`docs/reference/QUE_EXISTE_HOY.md`); Oído conecta y no es agencia ni
 * empleador (nunca «contratamos», «te mandamos personal» ni «empleo»); sin
 * montos de planes. `paginas-publicas.test.ts` lo controla.
 */

export type Pregunta = { pregunta: string; respuesta: string };
export type Boton = { label: string; href: string };

export type PaginaPublica = {
  ruta: string;
  /** El nombre corto, para el pie y las migas. */
  nombre: string;
  /** Lo que muestra Google (hasta unos 60 caracteres). */
  titulo: string;
  /** Hasta unos 155 caracteres. */
  descripcion: string;
  h1: string;
  bajada: string;
  preguntas: Pregunta[];
  principal: Boton;
  secundario?: Boton;
};

export const ALTA_LOCAL = "/register?rol=comercio";
export const ALTA_TRABAJO = "/register?rol=trabajador";

export const COMO_FUNCIONA: PaginaPublica = {
  ruta: "/como-funciona",
  nombre: "Cómo funciona",
  titulo: "Qué es Oído y cómo funciona",
  descripcion:
    "Oído es una plataforma argentina que conecta locales gastronómicos con personal cerca. El local publica un turno, se postulan y elige. Sin comisión.",
  h1: "Qué es Oído y cómo funciona",
  bajada: "Una plataforma argentina que conecta locales gastronómicos con quienes trabajan en gastronomía.",
  preguntas: [
    PREGUNTA_YA_FUNCIONA,
    {
      pregunta: "¿Qué es Oído?",
      respuesta:
        "Una plataforma argentina que conecta locales gastronómicos con personas que trabajan en gastronomía, para cubrir turnos.",
    },
    {
      pregunta: "¿Oído es una agencia?",
      respuesta: "No. Oído conecta. El turno lo acuerdan el local y la persona, y el local le paga directo.",
    },
    {
      pregunta: "¿Es confiable?",
      respuesta:
        "Cada persona tiene reseñas y puntualidad de sus turnos anteriores, y puede verificar su identidad. Los locales pueden verificar su comercio.",
    },
    { pregunta: "¿Dónde funciona?", respuesta: "En la Ciudad de Buenos Aires. Abrimos barrio por barrio." },
  ],
  principal: { label: "Necesito personal", href: ALTA_LOCAL },
  secundario: { label: "Quiero trabajar", href: ALTA_TRABAJO },
};

export const PARA_COMERCIOS: PaginaPublica = {
  ruta: "/para-comercios",
  nombre: "Para locales",
  titulo: "Oído para locales: pedí mozos, bartenders y cocineros",
  descripcion:
    "Publicá un turno y les llega a mozos, bartenders, cocineros y más cerca de tu local. Elegís a quién sumar, sin comisión por turno.",
  h1: "Cubrí un turno sin buscar por WhatsApp",
  bajada: "Publicás el turno y les llega a quienes trabajan en ese puesto cerca de tu local.",
  preguntas: [
    PREGUNTA_YA_FUNCIONA,
    {
      pregunta: "¿Cuánto tarda en llegar alguien?",
      respuesta:
        "Depende del puesto, la zona y el horario. El aviso les llega enseguida a quienes trabajan en ese puesto cerca de tu local.",
    },
    {
      pregunta: "¿Cómo le pago a quien trabaja?",
      respuesta: "Directo, como acuerden. Oído no cobra comisión por turno ni pasa la plata por el medio.",
    },
    {
      pregunta: "¿Qué pasa si no viene?",
      respuesta: "Lo marcás como ausente y elegís a otra persona de las que se postularon.",
    },
    { pregunta: "¿Qué puestos puedo pedir?", respuesta: "Veinte: de salón, barra, cocina, eventos y limpieza." },
  ],
  principal: { label: "Crear la cuenta de mi local", href: ALTA_LOCAL },
};

export const PARA_TRABAJAR: PaginaPublica = {
  ruta: "/para-trabajar",
  nombre: "Para trabajar",
  titulo: "Oído para trabajar: turnos en gastronomía cerca tuyo",
  descripcion:
    "Turnos de mozo, bartender, cocinero, bachero y más en locales de tu zona. Te postulás desde el celular y el local te paga directo. Gratis.",
  h1: "Turnos de gastronomía cerca tuyo",
  bajada: "Si trabajás en gastronomía, en Oído te llegan los turnos de los locales de tu zona.",
  preguntas: [
    { pregunta: "¿Cuánto cuesta?", respuesta: "Nada. Para trabajar, Oído es gratis." },
    {
      pregunta: "¿Cómo me anoto?",
      respuesta: "Te creás la cuenta, armás tu perfil y tildás tus puestos y tu zona.",
    },
    { pregunta: "¿Quién me paga?", respuesta: "El local, directo, como acuerden." },
    { pregunta: "¿Puedo sumar o sacar puestos?", respuesta: "Sí, cuando quieras, desde tu perfil." },
  ],
  principal: { label: "Quiero trabajar", href: ALTA_TRABAJO },
};

export const PRECIOS: PaginaPublica = {
  ruta: "/precios",
  nombre: "Precios",
  titulo: "Precios de Oído para locales gastronómicos",
  descripcion:
    "Oído no cobra comisión por turno y es gratis para quienes trabajan. Los planes para locales se anuncian pronto: creá la cuenta y te avisamos.",
  h1: "Planes para tu local",
  bajada: "Los planes para locales se anuncian pronto.",
  preguntas: [
    { pregunta: "¿Oído cobra comisión por turno?", respuesta: "No." },
    { pregunta: "¿Cuánto cuesta para trabajar?", respuesta: "Nada." },
    {
      pregunta: "¿Cuándo se anuncian los planes?",
      respuesta: "Pronto. Si creás la cuenta de tu local, te avisamos.",
    },
  ],
  principal: { label: "Crear la cuenta de mi local", href: ALTA_LOCAL },
};

export const BUENOS_AIRES: PaginaPublica = {
  ruta: "/buenos-aires",
  nombre: "Buenos Aires",
  titulo: "Personal gastronómico en Buenos Aires (CABA) | Oído",
  descripcion:
    "Mozos, bartenders, cocineros, bacheros y más para locales de la Ciudad de Buenos Aires. Publicá un turno en Oído y elegí entre quienes están cerca.",
  h1: "Personal gastronómico en la Ciudad de Buenos Aires",
  bajada: "Oído funciona en la Ciudad de Buenos Aires y abre barrio por barrio.",
  preguntas: [
    {
      pregunta: "¿En qué barrios funciona?",
      respuesta:
        "Abrimos barrio por barrio, cuando se anota suficiente gente para cubrir los turnos. El aviso les llega primero a quienes están más cerca del local.",
    },
    { pregunta: "¿Funciona fuera de CABA?", respuesta: "Por ahora, en la Ciudad de Buenos Aires." },
  ],
  principal: { label: "Necesito personal", href: ALTA_LOCAL },
  secundario: { label: "Quiero trabajar", href: ALTA_TRABAJO },
};

export const PUESTOS_LISTA: PaginaPublica = {
  ruta: "/puestos",
  nombre: "Puestos",
  titulo: "Puestos de gastronomía que podés pedir en Oído",
  descripcion:
    "Mozo, bartender, cocinero, bachero, barista, parrillero, pizzero y más: los 20 puestos gastronómicos que un local puede pedir en Oído.",
  h1: "Puestos de gastronomía",
  bajada: "Los veinte puestos que un local puede pedir en Oído.",
  preguntas: [],
  principal: { label: "Crear la cuenta de mi local", href: ALTA_LOCAL },
  secundario: { label: "Quiero trabajar", href: ALTA_TRABAJO },
};

/** En el orden del pie de la portada. */
export const PAGINAS_FIJAS: PaginaPublica[] = [
  COMO_FUNCIONA,
  PARA_COMERCIOS,
  PARA_TRABAJAR,
  PRECIOS,
  PUESTOS_LISTA,
  BUENOS_AIRES,
];

// ── Puestos ──────────────────────────────────────────────────────────────

export type Grupo = "Salón" | "Barra" | "Cocina" | "Otros";

type DatosPuesto = {
  slug: string;
  /** Como se busca: «Mozo», «Parrillero». */
  nombre: string;
  /** En la lista de puestos: «Mozo/a». */
  etiqueta: string;
  /** Qué se pide: «un mozo», «personal de salón». */
  pedir: string;
  /** «trabajás de mozo», «trabajás en eventos». */
  trabajas: string;
  queHace: string;
  grupo: Grupo;
};

const DATOS: Record<WorkerSkill, DatosPuesto> = {
  mozo: { slug: "mozo", nombre: "Mozo", etiqueta: "Mozo/a", pedir: "un mozo", trabajas: "de mozo", grupo: "Salón", queHace: "Atiende las mesas: toma el pedido, lleva los platos y cobra." },
  runner: { slug: "runner", nombre: "Runner", etiqueta: "Runner", pedir: "un runner", trabajas: "de runner", grupo: "Salón", queHace: "Lleva los platos de la cocina a la mesa y ayuda al salón en los picos." },
  personal_salon: { slug: "personal-de-salon", nombre: "Personal de salón", etiqueta: "Personal de salón", pedir: "personal de salón", trabajas: "en el salón", grupo: "Salón", queHace: "Prepara y ordena el salón, repone y da una mano donde haga falta." },
  encargado_salon: { slug: "encargado-de-salon", nombre: "Encargado de salón", etiqueta: "Encargado/a de salón", pedir: "un encargado de salón", trabajas: "de encargado de salón", grupo: "Salón", queHace: "Organiza el salón en el turno: reparte las mesas, resuelve y coordina con la cocina." },
  recepcionista: { slug: "recepcionista", nombre: "Recepcionista", etiqueta: "Recepcionista", pedir: "un recepcionista", trabajas: "de recepcionista", grupo: "Salón", queHace: "Recibe a la gente, maneja las reservas y la espera." },
  cajero: { slug: "cajero", nombre: "Cajero", etiqueta: "Cajero/a", pedir: "un cajero", trabajas: "de cajero", grupo: "Salón", queHace: "Cobra en caja, abre y cierra la caja del turno." },
  bartender: { slug: "bartender", nombre: "Bartender", etiqueta: "Bartender", pedir: "un bartender", trabajas: "de bartender", grupo: "Barra", queHace: "Arma tragos y atiende la barra." },
  ayudante_barra: { slug: "ayudante-de-barra", nombre: "Ayudante de barra", etiqueta: "Ayudante de barra", pedir: "un ayudante de barra", trabajas: "de ayudante de barra", grupo: "Barra", queHace: "Repone hielo, vasos y botellas, y deja la barra lista para que no se corte el servicio." },
  barista: { slug: "barista", nombre: "Barista", etiqueta: "Barista", pedir: "un barista", trabajas: "de barista", grupo: "Barra", queHace: "Prepara el café y las bebidas de la cafetería." },
  sommelier: { slug: "sommelier", nombre: "Sommelier", etiqueta: "Sommelier", pedir: "un sommelier", trabajas: "de sommelier", grupo: "Barra", queHace: "Recomienda y sirve los vinos, y cuida la carta y la bodega en el servicio." },
  cocinero: { slug: "cocinero", nombre: "Cocinero", etiqueta: "Cocinero/a", pedir: "un cocinero", trabajas: "de cocinero", grupo: "Cocina", queHace: "Cocina en su partida y saca los platos del servicio." },
  ayudante_cocina: { slug: "ayudante-de-cocina", nombre: "Ayudante de cocina", etiqueta: "Ayudante de cocina", pedir: "un ayudante de cocina", trabajas: "de ayudante de cocina", grupo: "Cocina", queHace: "Hace la mise en place y ayuda a la cocina en el servicio." },
  parrillero: { slug: "parrillero", nombre: "Parrillero", etiqueta: "Parrillero/a", pedir: "un parrillero", trabajas: "de parrillero", grupo: "Cocina", queHace: "Maneja la parrilla: el fuego, los cortes y los puntos." },
  pizzero: { slug: "pizzero", nombre: "Pizzero", etiqueta: "Pizzero/a", pedir: "un pizzero", trabajas: "de pizzero", grupo: "Cocina", queHace: "Arma y hornea las pizzas, y maneja el horno." },
  pastelero: { slug: "pastelero", nombre: "Pastelero", etiqueta: "Pastelero/a", pedir: "un pastelero", trabajas: "de pastelero", grupo: "Cocina", queHace: "Hace postres, tortas y la pastelería del local." },
  panadero: { slug: "panadero", nombre: "Panadero", etiqueta: "Panadero/a", pedir: "un panadero", trabajas: "de panadero", grupo: "Cocina", queHace: "Hace el pan y las facturas, muchas veces de madrugada." },
  sushiman: { slug: "sushiman", nombre: "Sushiman", etiqueta: "Sushiman", pedir: "un sushiman", trabajas: "de sushiman", grupo: "Cocina", queHace: "Prepara sushi y piezas de cocina japonesa en la barra." },
  bachero: { slug: "bachero", nombre: "Bachero", etiqueta: "Bachero/a", pedir: "un bachero", trabajas: "de bachero", grupo: "Cocina", queHace: "Lava la vajilla y las ollas, y mantiene la bacha al día en el servicio." },
  personal_eventos: { slug: "personal-de-eventos", nombre: "Personal de eventos", etiqueta: "Personal de eventos", pedir: "personal para eventos", trabajas: "en eventos", grupo: "Otros", queHace: "Trabaja en casamientos, fiestas y eventos: servicio, armado y desarmado." },
  maestranza: { slug: "maestranza-y-limpieza", nombre: "Maestranza y limpieza", etiqueta: "Maestranza y limpieza", pedir: "personal de maestranza y limpieza", trabajas: "en maestranza y limpieza", grupo: "Otros", queHace: "Limpia y ordena el local, antes de abrir o después del cierre." },
};

export type PuestoPublico = DatosPuesto & { skill: WorkerSkill; pagina: PaginaPublica };

function paginaDePuesto(skill: WorkerSkill, d: DatosPuesto): PaginaPublica {
  const base = `${d.nombre} para tu local, cuando lo necesitás`;
  const conMarca = `${base} | Oído`;
  return {
    ruta: `/puestos/${d.slug}`,
    nombre: d.nombre,
    // Google corta cerca de los 60 caracteres: la marca va sólo si entra.
    titulo: conMarca.length <= 60 ? conMarca : base,
    descripcion: `¿Necesitás ${d.pedir} para hoy o para un evento? Publicá el turno en Oído y elegí entre quienes están cerca de tu local. Sin comisión.`,
    h1: `${d.nombre} para tu local`,
    bajada: d.queHace,
    preguntas: [
      {
        pregunta: `¿Cómo pido ${d.pedir} para hoy?`,
        respuesta: `Publicás el turno en Oído con el puesto, el horario y el pago. Les llega a quienes trabajan ${d.trabajas} cerca de tu local, se postulan y elegís a quién sumar.`,
      },
      { pregunta: "¿Cómo le pago?", respuesta: "Directo, como acuerden. Oído no cobra comisión por turno." },
    ],
    principal: { label: `Pedir ${d.pedir}`, href: ALTA_LOCAL },
    secundario: { label: "Quiero trabajar", href: ALTA_TRABAJO },
  };
}

/** Los 20 puestos, en el orden de la app (`WORKER_SKILLS`). */
export const PUESTOS_PUBLICOS: PuestoPublico[] = WORKER_SKILLS.map((skill) => ({
  ...DATOS[skill],
  skill,
  pagina: paginaDePuesto(skill, DATOS[skill]),
}));

export const GRUPOS: Grupo[] = ["Salón", "Barra", "Cocina", "Otros"];

export function puestoPorSlug(slug: string): PuestoPublico | undefined {
  return PUESTOS_PUBLICOS.find((p) => p.slug === slug);
}

/** Todas las páginas públicas, para el mapa del sitio y las pruebas. */
export const TODAS_LAS_PAGINAS: PaginaPublica[] = [...PAGINAS_FIJAS, ...PUESTOS_PUBLICOS.map((p) => p.pagina)];

// ── Datos estructurados ──────────────────────────────────────────────────

export function preguntasFrecuentes(preguntas: Pregunta[]): Record<string, unknown> | null {
  if (preguntas.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: preguntas.map((p) => ({
      "@type": "Question",
      name: p.pregunta,
      acceptedAnswer: { "@type": "Answer", text: p.respuesta },
    })),
  };
}

export function migas(siteUrl: string, pasos: { nombre: string; ruta: string }[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [{ nombre: "Oído", ruta: "/" }, ...pasos].map((p, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: p.nombre,
      item: `${siteUrl}${p.ruta === "/" ? "" : p.ruta}`,
    })),
  };
}

/**
 * `Service` de la página de un puesto: qué se puede pedir, quién lo ofrece y
 * dónde (2026-12-15). Oído va como proveedor de la plataforma, atado por `@id`
 * a la `Organization` de la portada; sin precios. No es `JobPosting`: eso es
 * sólo para un turno real y abierto (`jobPostingDe`, en `/turno/[id]`).
 */
export function servicioDePuesto(p: PuestoPublico): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    name: p.pagina.h1,
    serviceType: p.nombre,
    description: p.pagina.descripcion,
    url: `${SITE_URL}${p.pagina.ruta}`,
    provider: { "@type": "Organization", "@id": ORGANIZACION_ID, name: "Oído", url: SITE_URL },
    areaServed: { "@type": "City", name: "Ciudad Autónoma de Buenos Aires" },
    audience: { "@type": "BusinessAudience", name: "Locales gastronómicos" },
  };
}

/**
 * Título (`absolute`, sin el « — Oído» de la plantilla: cada título ya dice
 * Oído o es una pregunta de búsqueda), descripción, canónica y vista previa.
 * Un `openGraph` propio reemplaza el del layout: va con `OG_COMUN`.
 */
export function metadataDe(p: PaginaPublica): Metadata {
  return {
    title: { absolute: p.titulo },
    description: p.descripcion,
    alternates: { canonical: p.ruta },
    openGraph: { ...OG_COMUN, title: p.titulo, description: p.descripcion, url: p.ruta },
    twitter: { card: "summary_large_image", title: p.titulo, description: p.descripcion },
  };
}
