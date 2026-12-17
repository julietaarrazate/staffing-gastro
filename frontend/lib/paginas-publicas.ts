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
 * empleador (nunca «contratamos» ni «te mandamos personal»; el local sí
 * «contrata», y se puede decir que Oído no es una agencia de empleo: Abril,
 * 2026-12-17); sin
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
  titulo: "Qué es Oído y cómo funciona | Personal gastronómico",
  descripcion:
    "Oído conecta locales gastronómicos con trabajadores de su zona. Publicá turnos, recibí postulaciones y elegí según perfil y experiencia. Sin comisión por turno.",
  h1: "Cómo funciona Oído",
  bajada:
    "Una plataforma para conectar locales gastronómicos con profesionales del sector y facilitar la cobertura de turnos.",
  preguntas: [
    PREGUNTA_YA_FUNCIONA,
    {
      pregunta: "¿Qué es Oído?",
      respuesta:
        "Es una plataforma que conecta establecimientos gastronómicos con trabajadores para cubrir necesidades de personal por turno.",
    },
    {
      pregunta: "¿Oído es una agencia de empleo?",
      respuesta:
        "No. Oído facilita la conexión entre las partes. El establecimiento selecciona al trabajador, acuerda las condiciones y realiza el pago directamente.",
    },
    {
      pregunta: "¿Cómo funciona el sistema de reputación?",
      respuesta:
        "Los perfiles pueden mostrar reseñas y registros de puntualidad de trabajos anteriores. También contemplan verificaciones de identidad para trabajadores y de comercio para establecimientos.",
    },
    { pregunta: "¿Dónde opera Oído?", respuesta: "En la Ciudad de Buenos Aires, con una apertura progresiva por barrios." },
  ],
  principal: { label: "Necesito personal", href: ALTA_LOCAL },
  secundario: { label: "Quiero trabajar", href: ALTA_TRABAJO },
};

export const PARA_COMERCIOS: PaginaPublica = {
  ruta: "/para-comercios",
  nombre: "Para locales",
  titulo: "Personal gastronómico para tu local | Oído",
  descripcion:
    "Encontrá mozos, bartenders, cocineros y más para cubrir turnos. Publicá tu búsqueda, recibí postulaciones y elegí a quién incorporar. Sin comisión por turno.",
  h1: "Encontrá personal gastronómico para cubrir tus turnos",
  bajada: "Accedé a trabajadores de distintos perfiles gastronómicos y gestioná tus búsquedas desde una sola plataforma.",
  preguntas: [
    PREGUNTA_YA_FUNCIONA,
    {
      pregunta: "¿Cuánto tarda en llegar una postulación?",
      respuesta:
        "Depende del puesto, la ubicación y el horario del turno. Una vez publicada, la búsqueda se notifica a los trabajadores compatibles que se encuentran en la zona.",
    },
    {
      pregunta: "¿Cómo se realiza el pago?",
      respuesta:
        "El establecimiento acuerda las condiciones y paga directamente al trabajador. Oído no cobra comisión por turno ni procesa ese pago.",
    },
    {
      pregunta: "¿Qué sucede si el trabajador seleccionado no se presenta?",
      respuesta:
        "Podés registrar la ausencia y seleccionar a otra persona entre quienes se hayan postulado, sin necesidad de crear una nueva publicación.",
    },
    {
      pregunta: "¿Qué perfiles puedo contratar?",
      respuesta: "Oído contempla 20 perfiles de salón, barra, cocina, eventos y limpieza.",
    },
  ],
  principal: { label: "Crear cuenta para mi local", href: ALTA_LOCAL },
};

export const PARA_TRABAJAR: PaginaPublica = {
  ruta: "/para-trabajar",
  nombre: "Para trabajar",
  titulo: "Turnos de trabajo gastronómico cerca de tu zona | Oído",
  descripcion:
    "Trabajo en gastronomía: mozos, bartenders, cocineros, bacheros y más. Creá tu perfil, postulate desde el celular y cobrá directo del establecimiento. Gratis.",
  h1: "Encontrá oportunidades de trabajo en gastronomía",
  bajada: "Conocé los turnos disponibles en establecimientos de tu zona y postulate según tu experiencia y disponibilidad.",
  preguntas: [
    {
      pregunta: "¿Cuánto cuesta usar Oído?",
      respuesta: "Nada. El registro y el uso de la plataforma para trabajadores son gratuitos.",
    },
    {
      pregunta: "¿Cómo empiezo?",
      respuesta: "Creá tu cuenta, completá tu perfil profesional e indicá los puestos y la zona en la que buscás trabajar.",
    },
    {
      pregunta: "¿Quién realiza el pago?",
      respuesta: "El establecimiento que te contrata. Las condiciones se acuerdan directamente entre ambas partes.",
    },
    {
      pregunta: "¿Puedo modificar los puestos de mi perfil?",
      respuesta: "Sí. Podés actualizar los puestos y la zona de trabajo desde tu perfil cuando lo necesites.",
    },
  ],
  principal: { label: "Crear mi perfil profesional", href: ALTA_TRABAJO },
};

export const PRECIOS: PaginaPublica = {
  ruta: "/precios",
  nombre: "Precios",
  titulo: "Precios y planes de Oído para locales gastronómicos",
  descripcion:
    "Cómo funcionan los precios de Oído: gratis para trabajadores y sin comisión por turno. Los planes para establecimientos se anuncian próximamente.",
  h1: "Planes y precios de Oído",
  bajada: "Un modelo pensado para conectar establecimientos gastronómicos con trabajadores, sin cobrar comisión por cada turno.",
  preguntas: [
    {
      pregunta: "¿Oído cobra comisión por cada turno?",
      respuesta: "No. Oído no cobra comisión por contratación ni interviene en el pago entre las partes.",
    },
    {
      pregunta: "¿Tiene costo para los trabajadores?",
      respuesta: "No. El uso de la plataforma para trabajadores es gratuito.",
    },
    {
      pregunta: "¿Cuándo estarán disponibles los planes para establecimientos?",
      respuesta: "Los planes se comunicarán próximamente. Podés registrar tu establecimiento para recibir novedades.",
    },
  ],
  principal: { label: "Registrar mi establecimiento", href: ALTA_LOCAL },
};

export const BUENOS_AIRES: PaginaPublica = {
  ruta: "/buenos-aires",
  nombre: "Buenos Aires",
  titulo: "Personal gastronómico en Buenos Aires (CABA) | Oído",
  descripcion:
    "Mozos, bartenders, cocineros, bacheros y más para establecimientos de la Ciudad de Buenos Aires. Publicá turnos y recibí postulaciones de tu zona.",
  h1: "Personal gastronómico en Buenos Aires",
  bajada:
    "Oído conecta establecimientos y trabajadores gastronómicos en la Ciudad de Buenos Aires, con una expansión progresiva por barrios.",
  preguntas: [
    {
      pregunta: "¿En qué barrios está disponible Oído?",
      respuesta:
        "La apertura se realiza progresivamente por barrios, según la disponibilidad de trabajadores y establecimientos registrados. Podés crear tu cuenta para conocer las novedades de tu zona.",
    },
    {
      pregunta: "¿Oído funciona fuera de CABA?",
      respuesta: "Por el momento, la operación está concentrada en la Ciudad de Buenos Aires.",
    },
  ],
  principal: { label: "Necesito personal", href: ALTA_LOCAL },
  secundario: { label: "Quiero trabajar", href: ALTA_TRABAJO },
};

export const PUESTOS_LISTA: PaginaPublica = {
  ruta: "/puestos",
  nombre: "Puestos",
  titulo: "Perfiles y puestos gastronómicos disponibles en Oído",
  descripcion:
    "Conocé los 20 perfiles gastronómicos disponibles en Oído: salón, barra, cocina, eventos y limpieza. Encontrá el personal que necesita tu establecimiento.",
  h1: "Perfiles gastronómicos disponibles",
  bajada: "Conocé los perfiles profesionales que podés buscar para cubrir las necesidades de tu establecimiento.",
  preguntas: [],
  principal: { label: "Crear cuenta para mi local", href: ALTA_LOCAL },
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

export type Grupo = "Salón" | "Barra" | "Cocina" | "Otros servicios";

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
  /** Lo que busca el local, en plural donde suena natural: «mozos», «personal de eventos». */
  buscar: string;
  queHace: string;
  grupo: Grupo;
};

const DATOS: Record<WorkerSkill, DatosPuesto> = {
  mozo: { slug: "mozo", nombre: "Mozo", etiqueta: "Mozo/a", pedir: "un mozo", trabajas: "de mozo", buscar: "mozos", grupo: "Salón", queHace: "Atiende a los clientes, toma pedidos, sirve platos y gestiona el servicio de mesa." },
  runner: { slug: "runner", nombre: "Runner", etiqueta: "Runner", pedir: "un runner", trabajas: "de runner", buscar: "runners", grupo: "Salón", queHace: "Traslada platos entre cocina y salón y colabora con el equipo durante el servicio." },
  personal_salon: { slug: "personal-de-salon", nombre: "Personal de salón", etiqueta: "Personal de salón", pedir: "personal de salón", trabajas: "en el salón", buscar: "personal de salón", grupo: "Salón", queHace: "Prepara y mantiene el salón, organiza las mesas y colabora con las tareas operativas." },
  encargado_salon: { slug: "encargado-de-salon", nombre: "Encargado de salón", etiqueta: "Encargado/a de salón", pedir: "un encargado de salón", trabajas: "de encargado de salón", buscar: "encargados de salón", grupo: "Salón", queHace: "Coordina al equipo, distribuye las tareas y supervisa el funcionamiento del servicio." },
  recepcionista: { slug: "recepcionista", nombre: "Recepcionista", etiqueta: "Recepcionista", pedir: "un recepcionista", trabajas: "de recepcionista", buscar: "recepcionistas", grupo: "Salón", queHace: "Recibe a los clientes, gestiona reservas y organiza la asignación de mesas." },
  cajero: { slug: "cajero", nombre: "Cajero", etiqueta: "Cajero/a", pedir: "un cajero", trabajas: "de cajero", buscar: "cajeros", grupo: "Salón", queHace: "Gestiona los cobros y las operaciones de caja durante el turno." },
  bartender: { slug: "bartender", nombre: "Bartender", etiqueta: "Bartender", pedir: "un bartender", trabajas: "de bartender", buscar: "bartenders", grupo: "Barra", queHace: "Prepara cócteles y bebidas, y gestiona el servicio de barra." },
  ayudante_barra: { slug: "ayudante-de-barra", nombre: "Ayudante de barra", etiqueta: "Ayudante de barra", pedir: "un ayudante de barra", trabajas: "de ayudante de barra", buscar: "ayudantes de barra", grupo: "Barra", queHace: "Asiste en la preparación, reposición de insumos y organización de la barra." },
  barista: { slug: "barista", nombre: "Barista", etiqueta: "Barista", pedir: "un barista", trabajas: "de barista", buscar: "baristas", grupo: "Barra", queHace: "Prepara café y otras bebidas siguiendo los estándares del establecimiento." },
  sommelier: { slug: "sommelier", nombre: "Sommelier", etiqueta: "Sommelier", pedir: "un sommelier", trabajas: "de sommelier", buscar: "sommeliers", grupo: "Barra", queHace: "Asesora sobre vinos, realiza recomendaciones y participa en el servicio de bebidas." },
  cocinero: { slug: "cocinero", nombre: "Cocinero", etiqueta: "Cocinero/a", pedir: "un cocinero", trabajas: "de cocinero", buscar: "cocineros", grupo: "Cocina", queHace: "Elabora preparaciones en su partida y participa en la ejecución del servicio." },
  ayudante_cocina: { slug: "ayudante-de-cocina", nombre: "Ayudante de cocina", etiqueta: "Ayudante de cocina", pedir: "un ayudante de cocina", trabajas: "de ayudante de cocina", buscar: "ayudantes de cocina", grupo: "Cocina", queHace: "Colabora en la mise en place, preparación de ingredientes y tareas de cocina." },
  parrillero: { slug: "parrillero", nombre: "Parrillero", etiqueta: "Parrillero/a", pedir: "un parrillero", trabajas: "de parrillero", buscar: "parrilleros", grupo: "Cocina", queHace: "Gestiona la parrilla, controla el fuego y prepara carnes según los puntos de cocción requeridos." },
  pizzero: { slug: "pizzero", nombre: "Pizzero", etiqueta: "Pizzero/a", pedir: "un pizzero", trabajas: "de pizzero", buscar: "pizzeros", grupo: "Cocina", queHace: "Prepara y hornea pizzas, y gestiona las tareas propias del puesto." },
  pastelero: { slug: "pastelero", nombre: "Pastelero", etiqueta: "Pastelero/a", pedir: "un pastelero", trabajas: "de pastelero", buscar: "pasteleros", grupo: "Cocina", queHace: "Elabora postres, tortas y productos de pastelería." },
  panadero: { slug: "panadero", nombre: "Panadero", etiqueta: "Panadero/a", pedir: "un panadero", trabajas: "de panadero", buscar: "panaderos", grupo: "Cocina", queHace: "Prepara panificados y productos de panadería para el establecimiento." },
  sushiman: { slug: "sushiman", nombre: "Sushiman", etiqueta: "Sushiman", pedir: "un sushiman", trabajas: "de sushiman", buscar: "sushiman", grupo: "Cocina", queHace: "Elabora sushi y otras preparaciones de cocina japonesa." },
  bachero: { slug: "bachero", nombre: "Bachero", etiqueta: "Bachero/a", pedir: "un bachero", trabajas: "de bachero", buscar: "bacheros", grupo: "Cocina", queHace: "Gestiona el lavado de vajilla, utensilios y equipamiento de cocina, manteniendo el área de trabajo organizada." },
  personal_eventos: { slug: "personal-de-eventos", nombre: "Personal de eventos", etiqueta: "Personal de eventos", pedir: "personal para eventos", trabajas: "en eventos", buscar: "personal de eventos", grupo: "Otros servicios", queHace: "Participa en tareas de servicio, montaje y desmontaje en eventos y celebraciones." },
  maestranza: { slug: "maestranza-y-limpieza", nombre: "Maestranza y limpieza", etiqueta: "Maestranza y limpieza", pedir: "personal de maestranza y limpieza", trabajas: "en maestranza y limpieza", buscar: "personal de maestranza y limpieza", grupo: "Otros servicios", queHace: "Realiza tareas de limpieza, higiene y mantenimiento de los espacios del establecimiento." },
};

export type PuestoPublico = DatosPuesto & { skill: WorkerSkill; pagina: PaginaPublica };

function paginaDePuesto(skill: WorkerSkill, d: DatosPuesto): PaginaPublica {
  const Buscar = d.buscar.charAt(0).toUpperCase() + d.buscar.slice(1);
  const base = `${Buscar} para tu local gastronómico`;
  const conMarca = `${base} | Oído`;
  return {
    ruta: `/puestos/${d.slug}`,
    nombre: d.nombre,
    // Google corta cerca de los 60 caracteres: la marca va sólo si entra.
    titulo: conMarca.length <= 60 ? conMarca : base,
    descripcion: `¿Necesitás ${d.pedir} para un turno o evento? Publicá tu búsqueda en Oído y recibí postulaciones de tu zona. Sin comisión por turno.`,
    h1: `Buscá ${d.buscar} para tu establecimiento`,
    bajada: d.queHace,
    preguntas: [
      {
        pregunta: `¿Cómo puedo contratar ${d.pedir} para un turno?`,
        respuesta:
          "Publicá la búsqueda con la fecha, el horario y las condiciones. Recibirás postulaciones de trabajadores de tu zona para seleccionar al profesional que necesites.",
      },
      {
        pregunta: "¿Cómo se realiza el pago?",
        respuesta: "El establecimiento acuerda las condiciones y paga directamente al trabajador. Oído no cobra comisión por turno.",
      },
    ],
    principal: { label: `Buscar ${d.buscar}`, href: ALTA_LOCAL },
    secundario: { label: "Crear mi perfil", href: ALTA_TRABAJO },
  };
}

/** «de mozo» → «como mozo»; «en eventos» queda igual. Para «Si trabajás …». */
export function comoTrabajas(p: { trabajas: string }): string {
  return p.trabajas.replace(/^de /, "como ");
}

/** Los 20 puestos, en el orden de la app (`WORKER_SKILLS`). */
export const PUESTOS_PUBLICOS: PuestoPublico[] = WORKER_SKILLS.map((skill) => ({
  ...DATOS[skill],
  skill,
  pagina: paginaDePuesto(skill, DATOS[skill]),
}));

export const GRUPOS: Grupo[] = ["Salón", "Barra", "Cocina", "Otros servicios"];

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
