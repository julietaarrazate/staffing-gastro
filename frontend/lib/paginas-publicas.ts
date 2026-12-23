import type { Metadata } from "next";
import { PREGUNTA_YA_FUNCIONA } from "@/components/landing/preguntas";
import { OG_COMUN, X_COMUN } from "@/lib/og";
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
  /**
   * La respuesta directa, arriba de todo: qué es, para quién, dónde y cuánto
   * cuesta, en una o dos frases que se entienden solas. Es lo que citan los
   * asistentes (GEO) y va también a `llms-full.txt`.
   */
  resumen: string;
  preguntas: Pregunta[];
  principal: Boton;
  secundario?: Boton;
};

/**
 * Cuándo cambió por última vez el texto de las páginas públicas: va como
 * `lastModified` en el mapa del sitio. Se cambia a mano en el mismo PR que
 * cambia un texto de este archivo; nunca la fecha del pedido.
 */
export const CONTENIDO_ACTUALIZADO = "2026-12-17";

export const ALTA_LOCAL = "/register?rol=comercio";
export const ALTA_TRABAJO = "/register?rol=trabajador";

export const COMO_FUNCIONA: PaginaPublica = {
  ruta: "/como-funciona",
  nombre: "Cómo funciona",
  titulo: "Qué es Oído y cómo funciona | Turnos gastronómicos en CABA",
  descripcion:
    "Oído conecta locales gastronómicos con trabajadores de su zona. Publicá turnos, recibí postulaciones y elegí según perfil y experiencia. Sin comisión por turno.",
  h1: "Cómo funciona Oído",
  bajada:
    "Una plataforma para conectar locales gastronómicos con profesionales del sector y facilitar la cobertura de turnos.",
  resumen:
    "Oído es una plataforma web que conecta locales gastronómicos de la Ciudad de Buenos Aires con mozos, bartenders, cocineros y otros trabajadores para cubrir turnos. Es gratis para quien trabaja y no cobra comisión por turno.",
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
  titulo: "Conseguí mozos, bartenders y cocineros por turno | Oído",
  descripcion:
    "Publicá un turno y recibí postulaciones de mozos, bartenders, cocineros y más, cerca de tu local en CABA. Elegís a quién sumar. Sin comisión por turno.",
  h1: "Encontrá personal gastronómico para cubrir tus turnos",
  bajada: "Accedé a trabajadores de distintos perfiles gastronómicos y gestioná tus búsquedas desde una sola plataforma.",
  resumen:
    "Con Oído, un local gastronómico de la Ciudad de Buenos Aires publica un turno, recibe postulaciones de trabajadores de la zona y elige a quién sumar. Oído no cobra comisión por turno: el local acuerda las condiciones y paga directamente.",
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
  titulo: "Trabajo en gastronomía por turno en CABA | Oído",
  descripcion:
    "Turnos de mozo, bartender, cocinero, bachero y más en locales de CABA. Creá tu perfil gratis, postulate desde el celular y cobrá directo del local.",
  h1: "Trabajo en gastronomía por turno",
  bajada: "Conocé los turnos de establecimientos de tu zona y postulate según tu experiencia y disponibilidad.",
  resumen:
    "Oído es gratis para quien trabaja en gastronomía en la Ciudad de Buenos Aires: creás tu perfil, elegís tus puestos y tu zona, recibís avisos de turnos de locales cercanos y te postulás desde el celular. El local te paga directamente.",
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
    {
      pregunta: "¿Tengo que trabajar siempre en el mismo local?",
      respuesta: "No. Te postulás a los turnos que te interesan, en los locales que elijas, y cada local decide a quién sumar.",
    },
  ],
  principal: { label: "Crear mi perfil profesional", href: ALTA_TRABAJO },
};

export const PRECIOS: PaginaPublica = {
  ruta: "/precios",
  nombre: "Precios",
  titulo: "¿Cuánto cuesta Oído? Gratis para trabajar, sin comisión",
  descripcion:
    "Oído es gratis para quien trabaja en gastronomía y no le cobra comisión por turno al local: el pago lo hace el local directo. Durante la beta no se cobra.",
  h1: "Cuánto cuesta Oído",
  bajada: "Gratis para quien trabaja y sin comisión por turno para los locales.",
  resumen:
    "Para quien trabaja en gastronomía en la Ciudad de Buenos Aires, Oído es gratis. A los locales, Oído no les cobra comisión por turno ni maneja el pago: lo acuerdan y lo hacen directamente con quien trabaja. Durante la beta no se cobra; después va a haber planes mensuales para locales.",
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
      pregunta: "¿Oído se queda con una parte de lo que cobro por un turno?",
      respuesta: "No. El local te paga directamente lo que acordaron; Oído no maneja ese dinero ni descuenta comisión.",
    },
    {
      pregunta: "¿Cuándo estarán disponibles los planes para establecimientos?",
      respuesta: "Durante la beta no se cobra. Después va a haber planes mensuales: podés registrar tu establecimiento para recibir novedades.",
    },
  ],
  principal: { label: "Registrar mi establecimiento", href: ALTA_LOCAL },
};

export const BUENOS_AIRES: PaginaPublica = {
  ruta: "/buenos-aires",
  nombre: "Buenos Aires",
  titulo: "Trabajo y personal gastronómico en CABA | Oído",
  descripcion:
    "Oído conecta locales gastronómicos y trabajadores de la Ciudad de Buenos Aires: mozos, bartenders, cocineros, bacheros y más, cerca de cada local.",
  h1: "Personal gastronómico en Buenos Aires",
  bajada:
    "Oído conecta establecimientos y trabajadores gastronómicos en la Ciudad de Buenos Aires, con una expansión progresiva por barrios.",
  resumen:
    "Oído funciona en la Ciudad Autónoma de Buenos Aires (CABA) y abre barrio por barrio: conecta locales gastronómicos con trabajadores de su zona para cubrir turnos. Es gratis para quien trabaja y sin comisión por turno para el local.",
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
  titulo: "Puestos gastronómicos por turno en CABA | Oído",
  descripcion:
    "Los 20 puestos de Oído: salón, barra, cocina, eventos y limpieza. Qué hace cada uno y cómo trabajar o encontrar personal por turno en CABA.",
  h1: "Puestos gastronómicos",
  bajada: "Qué hace cada puesto y cómo trabajar o encontrar personal por turno.",
  resumen:
    "Oído cubre 20 puestos gastronómicos en la Ciudad de Buenos Aires, en salón, barra, cocina, eventos y limpieza. Cada uno tiene su página con las tareas típicas y cómo trabajar o encontrar personal por turno: gratis para quien trabaja y sin comisión para el local.",
  preguntas: [],
  // Primero quien trabaja, como en cada puesto (2026-12-17).
  principal: { label: "Quiero trabajar", href: ALTA_TRABAJO },
  secundario: { label: "Necesito personal", href: ALTA_LOCAL },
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
  /** Las tareas típicas de un turno en el puesto (3 o 4). */
  tareas: string[];
  /** Lo que suelen valorar los locales: conocimientos del oficio, nunca requisitos inventados ni cifras. */
  piden: string[];
  /** Cómo suelen ser los turnos de ese puesto. */
  turno: string;
  /** La pregunta propia del puesto (las otras dos son comunes). */
  pregunta: Pregunta;
};

/*
 * El contenido propio de cada puesto (2026-12-17, pedido: auditoría de SEO y
 * GEO): sin él, las 20 páginas eran la misma plantilla con otro nombre. Son
 * conocimientos generales del oficio; nada de sueldos, cantidades ni
 * requisitos legales que Oído no puede afirmar.
 */
const MANIPULADOR = "Carnet de manipulador de alimentos: si lo tenés, indicalo en tu perfil.";
const HORARIO_EN_LA_PUBLICACION = "El horario de cada turno figura en la publicación, antes de postularte.";

const DATOS: Record<WorkerSkill, DatosPuesto> = {
  mozo: {
    slug: "mozo", nombre: "Mozo", etiqueta: "Mozo/a", pedir: "un mozo", trabajas: "de mozo", buscar: "mozos", grupo: "Salón",
    queHace: "Atiende a los clientes, toma pedidos, sirve platos y gestiona el servicio de mesa.",
    tareas: ["Recibir a la mesa y presentar la carta.", "Tomar pedidos y pasarlos a cocina y barra.", "Servir platos y bebidas, y retirar la vajilla.", "Presentar la cuenta y cobrar si el local lo pide."],
    piden: ["Experiencia en servicio de mesa y manejo de bandeja.", "Buena atención y memoria para los pedidos.", "Conocer la carta del local antes de empezar el servicio."],
    turno: "Los turnos suelen cubrir el servicio de almuerzo o el de cena, y los locales suman refuerzos los fines de semana y en fechas especiales.",
    pregunta: { pregunta: "¿Puedo trabajar de mozo por turno sin estar fijo en un local?", respuesta: "Sí. En Oído te postulás a los turnos que te interesan y cada local elige según tu perfil y tu experiencia; con el tiempo, también por tus reseñas." },
  },
  runner: {
    slug: "runner", nombre: "Runner", etiqueta: "Runner", pedir: "un runner", trabajas: "de runner", buscar: "runners", grupo: "Salón",
    queHace: "Traslada platos entre cocina y salón y colabora con el equipo durante el servicio.",
    tareas: ["Llevar los platos del pase a la mesa correcta.", "Retirar vajilla y mantener despejado el pase.", "Avisar al mozo o a la cocina cuando algo se demora.", "Reponer cubiertos, servilletas y condimentos."],
    piden: ["Rapidez y orden en el salón.", "Conocer la numeración de mesas del local.", "Trabajo en equipo con mozos y cocina."],
    turno: "Es un puesto de horas pico: los locales lo suman cuando el salón está lleno y la cocina despacha muchos platos a la vez.",
    pregunta: { pregunta: "¿Qué diferencia hay entre un runner y un mozo?", respuesta: "El mozo atiende la mesa y toma los pedidos; el runner lleva los platos desde la cocina y colabora para que el servicio no se trabe." },
  },
  personal_salon: {
    slug: "personal-de-salon", nombre: "Personal de salón", etiqueta: "Personal de salón", pedir: "personal de salón", trabajas: "en el salón", buscar: "personal de salón", grupo: "Salón",
    queHace: "Prepara y mantiene el salón, organiza las mesas y colabora con las tareas operativas.",
    tareas: ["Armar y desarmar mesas antes y después del servicio.", "Reponer vajilla, cristalería y estaciones de servicio.", "Mantener el salón limpio y ordenado durante el turno.", "Dar apoyo a mozos y runners en los momentos de más trabajo."],
    piden: ["Orden y atención al detalle.", "Disposición para tareas variadas dentro del salón.", "Puntualidad para llegar antes de la apertura."],
    turno: "Muchos turnos empiezan antes de la apertura, para preparar el salón, o siguen después del cierre.",
    pregunta: { pregunta: "¿Sirve como primer trabajo en gastronomía?", respuesta: "Puede ser una buena forma de empezar en el salón. Indicá en tu perfil la experiencia que tengas; cada local decide a quién elegir." },
  },
  encargado_salon: {
    slug: "encargado-de-salon", nombre: "Encargado de salón", etiqueta: "Encargado/a de salón", pedir: "un encargado de salón", trabajas: "de encargado de salón", buscar: "encargados de salón", grupo: "Salón",
    queHace: "Coordina al equipo, distribuye las tareas y supervisa el funcionamiento del servicio.",
    tareas: ["Organizar al equipo de salón y repartir los sectores.", "Supervisar los tiempos del servicio y resolver imprevistos.", "Atender reclamos y situaciones con clientes.", "Coordinar con cocina y barra durante el servicio."],
    piden: ["Experiencia coordinando equipos de salón.", "Capacidad para decidir con el salón lleno.", "Conocer los procesos de apertura y cierre."],
    turno: "Los locales suelen buscarlo para cubrir francos, vacaciones o noches de mucha demanda en las que hace falta alguien que coordine.",
    pregunta: { pregunta: "¿Un local puede buscar un encargado de salón sólo por un turno?", respuesta: "Sí. El local publica el turno con el horario y las condiciones, y elige entre quienes se postulan con experiencia en el puesto." },
  },
  recepcionista: {
    slug: "recepcionista", nombre: "Recepcionista", etiqueta: "Recepcionista", pedir: "un recepcionista", trabajas: "de recepcionista", buscar: "recepcionistas", grupo: "Salón",
    queHace: "Recibe a los clientes, gestiona reservas y organiza la asignación de mesas.",
    tareas: ["Recibir a los clientes y acompañarlos a la mesa.", "Gestionar las reservas y la lista de espera.", "Organizar la ocupación del salón junto al encargado.", "Atender el teléfono y los mensajes del local."],
    piden: ["Trato cordial y buena presencia.", "Organización para manejar reservas y esperas.", "Manejo básico de sistemas de reservas."],
    turno: "Es habitual en restaurantes con reservas y en noches de mucha demanda, cuando la entrada necesita a alguien dedicado.",
    pregunta: { pregunta: "¿Qué hace un recepcionista en un restaurante?", respuesta: "Es la primera persona que ve el cliente: recibe, administra reservas y esperas, y organiza la asignación de mesas con el equipo de salón." },
  },
  cajero: {
    slug: "cajero", nombre: "Cajero", etiqueta: "Cajero/a", pedir: "un cajero", trabajas: "de cajero", buscar: "cajeros", grupo: "Salón",
    queHace: "Gestiona los cobros y las operaciones de caja durante el turno.",
    tareas: ["Cobrar en efectivo, con tarjeta y con medios digitales.", "Emitir comprobantes y registrar las operaciones.", "Abrir y cerrar la caja del turno.", "Coordinar con el salón las cuentas de cada mesa."],
    piden: ["Experiencia en manejo de caja y medios de pago.", "Prolijidad con los números.", "Atención al cliente en el mostrador."],
    turno: "Se busca sobre todo en locales de mostrador, cafeterías y horarios de mucho movimiento.",
    pregunta: { pregunta: "¿Qué experiencia piden para trabajar de cajero?", respuesta: "Depende del local; lo más común es haber manejado caja y distintos medios de pago. En tu perfil indicás tu experiencia para que el local la vea." },
  },
  bartender: {
    slug: "bartender", nombre: "Bartender", etiqueta: "Bartender", pedir: "un bartender", trabajas: "de bartender", buscar: "bartenders", grupo: "Barra",
    queHace: "Prepara cócteles y bebidas, y gestiona el servicio de barra.",
    tareas: ["Preparar cócteles clásicos y los de la carta del local.", "Servir vinos, cervezas y bebidas sin alcohol.", "Armar y reponer la barra antes del servicio.", "Cerrar la barra y dejarla limpia al terminar."],
    piden: ["Conocer la coctelería clásica.", "Velocidad y orden con la barra llena.", "Trato con el cliente del otro lado de la barra."],
    turno: "La demanda se concentra en las noches, los fines de semana y los eventos; muchos bares suman bartenders para las horas de más movimiento.",
    pregunta: { pregunta: "¿Puedo trabajar de bartender por turno en distintos bares?", respuesta: "Sí. Te postulás a los turnos que te interesan y cada bar elige según tu perfil, sin exclusividad con un solo local." },
  },
  ayudante_barra: {
    slug: "ayudante-de-barra", nombre: "Ayudante de barra", etiqueta: "Ayudante de barra", pedir: "un ayudante de barra", trabajas: "de ayudante de barra", buscar: "ayudantes de barra", grupo: "Barra",
    queHace: "Asiste en la preparación, reposición de insumos y organización de la barra.",
    tareas: ["Reponer hielo, vasos, frutas e insumos.", "Preparar garnish y la mise en place de la barra.", "Lavar y ordenar la cristalería.", "Dar apoyo al bartender en los momentos de más pedidos."],
    piden: ["Ganas de aprender el oficio de barra.", "Rapidez y orden.", "Trabajo en equipo con el bartender."],
    turno: "Es frecuente en bares con mucho movimiento nocturno y en eventos, donde la barra necesita apoyo constante.",
    pregunta: { pregunta: "¿Necesito experiencia para trabajar de ayudante de barra?", respuesta: "No siempre. Es un puesto en el que muchas personas empiezan en la barra; cada local decide según lo que necesita." },
  },
  barista: {
    slug: "barista", nombre: "Barista", etiqueta: "Barista", pedir: "un barista", trabajas: "de barista", buscar: "baristas", grupo: "Barra",
    queHace: "Prepara café y otras bebidas siguiendo los estándares del establecimiento.",
    tareas: ["Preparar espresso y bebidas con leche.", "Calibrar el molino y cuidar la máquina de café.", "Atender el mostrador y tomar pedidos.", "Mantener limpia y ordenada la estación de café."],
    piden: ["Experiencia con máquina de espresso.", "Técnica de texturizado de leche.", "Atención al público en el mostrador."],
    turno: "Las cafeterías suelen necesitar refuerzos por la mañana y los fines de semana.",
    pregunta: { pregunta: "¿Qué hace un barista en una cafetería?", respuesta: "Prepara el café y las bebidas de la carta, cuida la máquina y el molino, y en muchos locales también atiende el mostrador." },
  },
  sommelier: {
    slug: "sommelier", nombre: "Sommelier", etiqueta: "Sommelier", pedir: "un sommelier", trabajas: "de sommelier", buscar: "sommeliers", grupo: "Barra",
    queHace: "Asesora sobre vinos, realiza recomendaciones y participa en el servicio de bebidas.",
    tareas: ["Recomendar vinos según los platos y el gusto del cliente.", "Abrir, decantar y servir los vinos en la mesa.", "Cuidar la temperatura y el estado de los vinos del servicio.", "Acompañar degustaciones y maridajes."],
    piden: ["Formación o experiencia en vinos.", "Conocer la carta de vinos del local.", "Buena comunicación con el cliente."],
    turno: "Se busca para noches de servicio, degustaciones, maridajes y eventos.",
    pregunta: { pregunta: "¿Un local puede buscar un sommelier sólo para un evento?", respuesta: "Sí. El local publica el turno con la fecha y el horario del evento, y elige entre quienes se postulan." },
  },
  cocinero: {
    slug: "cocinero", nombre: "Cocinero", etiqueta: "Cocinero/a", pedir: "un cocinero", trabajas: "de cocinero", buscar: "cocineros", grupo: "Cocina",
    queHace: "Elabora preparaciones en su partida y participa en la ejecución del servicio.",
    tareas: ["Preparar los platos de su partida durante el servicio.", "Hacer la mise en place antes de abrir.", "Respetar recetas, porciones y tiempos de salida.", "Mantener la higiene y el orden de su puesto."],
    piden: ["Experiencia en cocina de servicio.", "Manejo de las técnicas de la partida que se busca.", MANIPULADOR],
    turno: "Los turnos suelen cubrir el servicio de almuerzo o el de cena, e incluyen la preparación previa y el cierre de la partida.",
    pregunta: { pregunta: "¿Qué conviene poner en el perfil para trabajar de cocinero por turno?", respuesta: "Los puestos en los que tenés experiencia, tu zona y lo que sabés hacer. Los locales ven tu perfil antes de elegir, y con el tiempo también tus reseñas y tu puntualidad." },
  },
  ayudante_cocina: {
    slug: "ayudante-de-cocina", nombre: "Ayudante de cocina", etiqueta: "Ayudante de cocina", pedir: "un ayudante de cocina", trabajas: "de ayudante de cocina", buscar: "ayudantes de cocina", grupo: "Cocina",
    queHace: "Colabora en la mise en place, preparación de ingredientes y tareas de cocina.",
    tareas: ["Lavar, pelar y cortar ingredientes.", "Preparar la mise en place de cada partida.", "Ayudar a emplatar en los momentos de más pedidos.", "Mantener limpias las mesadas y ordenada la cámara."],
    piden: ["Manejo básico de cuchillo y cortes.", "Orden e higiene en la cocina.", MANIPULADOR],
    turno: "Se suma sobre todo antes del servicio, para adelantar la producción, y en los días de más trabajo.",
    pregunta: { pregunta: "¿Qué diferencia hay entre ayudante de cocina y cocinero?", respuesta: "El cocinero está a cargo de las preparaciones de su partida; el ayudante prepara ingredientes y da apoyo para que la cocina llegue a tiempo." },
  },
  parrillero: {
    slug: "parrillero", nombre: "Parrillero", etiqueta: "Parrillero/a", pedir: "un parrillero", trabajas: "de parrillero", buscar: "parrilleros", grupo: "Cocina",
    queHace: "Gestiona la parrilla, controla el fuego y prepara carnes según los puntos de cocción requeridos.",
    tareas: ["Encender y controlar el fuego y las brasas.", "Preparar y salar los cortes.", "Cocinar carnes y achuras al punto pedido.", "Limpiar la parrilla al cierre."],
    piden: ["Experiencia con parrilla a leña o carbón.", "Conocer los cortes y los puntos de cocción.", "Resistencia para trabajar cerca del fuego."],
    turno: "La demanda crece los fines de semana, en feriados y en eventos.",
    pregunta: { pregunta: "¿Hay turnos de parrillero para eventos?", respuesta: "Un establecimiento puede publicar un turno para un evento con fecha y horario; quienes trabajan de parrillero en la zona pueden postularse." },
  },
  pizzero: {
    slug: "pizzero", nombre: "Pizzero", etiqueta: "Pizzero/a", pedir: "un pizzero", trabajas: "de pizzero", buscar: "pizzeros", grupo: "Cocina",
    queHace: "Prepara y hornea pizzas, y gestiona las tareas propias del puesto.",
    tareas: ["Preparar y estirar la masa.", "Armar las pizzas con los ingredientes de la carta.", "Manejar el horno y los tiempos de cocción.", "Mantener ordenada la mesada y la reposición."],
    piden: ["Experiencia con masa y horno.", "Velocidad en las horas pico.", MANIPULADOR],
    turno: "Los turnos más fuertes son las noches y los fines de semana, cuando se concentran los pedidos.",
    pregunta: { pregunta: "¿Puedo trabajar de pizzero en distintos locales?", respuesta: "Sí. Te postulás a los turnos que te interesan, sin exclusividad con un solo local, y cada uno elige según tu perfil." },
  },
  pastelero: {
    slug: "pastelero", nombre: "Pastelero", etiqueta: "Pastelero/a", pedir: "un pastelero", trabajas: "de pastelero", buscar: "pasteleros", grupo: "Cocina",
    queHace: "Elabora postres, tortas y productos de pastelería.",
    tareas: ["Elaborar tortas, postres y masas.", "Preparar cremas, rellenos y coberturas.", "Decorar y presentar las piezas.", "Organizar la producción del día."],
    piden: ["Formación o experiencia en pastelería.", "Precisión con recetas y medidas.", MANIPULADOR],
    turno: "Muchos turnos son de producción, por la mañana, y aumentan antes de las fechas especiales.",
    pregunta: { pregunta: "¿Qué hace un pastelero en un restaurante o una cafetería?", respuesta: "Elabora los postres, tortas y masas de la carta, y organiza la producción para que estén listos antes del servicio." },
  },
  panadero: {
    slug: "panadero", nombre: "Panadero", etiqueta: "Panadero/a", pedir: "un panadero", trabajas: "de panadero", buscar: "panaderos", grupo: "Cocina",
    queHace: "Prepara panificados y productos de panadería para el establecimiento.",
    tareas: ["Preparar masas y controlar la fermentación.", "Formar y hornear panes y facturas.", "Organizar la producción según los pedidos del día.", "Mantener limpio el sector de producción."],
    piden: ["Experiencia en panificación.", "Conocer los tiempos de fermentación y horneado.", "Disponibilidad para turnos muy temprano."],
    turno: "La producción suele empezar de madrugada o muy temprano, para que el pan esté listo antes de la apertura.",
    pregunta: { pregunta: "¿Los turnos de panadero son de madrugada?", respuesta: `Muchos sí, porque la producción se hace antes de abrir. ${HORARIO_EN_LA_PUBLICACION}` },
  },
  sushiman: {
    slug: "sushiman", nombre: "Sushiman", etiqueta: "Sushiman", pedir: "un sushiman", trabajas: "de sushiman", buscar: "sushiman", grupo: "Cocina",
    queHace: "Elabora sushi y otras preparaciones de cocina japonesa.",
    tareas: ["Preparar el arroz de sushi.", "Cortar pescados y otros ingredientes.", "Armar piezas, rolls y combinados.", "Cuidar la cadena de frío y la higiene de la barra."],
    piden: ["Experiencia en cocina japonesa.", "Técnica de corte y manejo de pescado.", MANIPULADOR],
    turno: "La demanda se concentra en las noches y los fines de semana, en el salón y en los pedidos para llevar.",
    pregunta: { pregunta: "¿Qué experiencia piden para trabajar de sushiman?", respuesta: "Lo más común es tener práctica con el arroz, los cortes y el armado de piezas. En tu perfil indicás tu experiencia para que el local la vea." },
  },
  bachero: {
    slug: "bachero", nombre: "Bachero", etiqueta: "Bachero/a", pedir: "un bachero", trabajas: "de bachero", buscar: "bacheros", grupo: "Cocina",
    queHace: "Gestiona el lavado de vajilla, utensilios y equipamiento de cocina, manteniendo el área de trabajo organizada.",
    tareas: ["Lavar vajilla, ollas y utensilios.", "Ordenar y reponer la vajilla limpia.", "Mantener limpios la bacha y los pisos de la cocina.", "Sacar la basura y separar los residuos."],
    piden: ["Rapidez y orden.", "Cuidado con la higiene.", "Trabajo en equipo con la cocina."],
    turno: "En las noches de mucho servicio es clave: sin bachero, la cocina se queda sin vajilla.",
    pregunta: { pregunta: "¿Necesito experiencia para trabajar de bachero?", respuesta: "No siempre. Es una puerta de entrada habitual a la cocina; cada local decide según lo que necesita." },
  },
  personal_eventos: {
    slug: "personal-de-eventos", nombre: "Personal de eventos", etiqueta: "Personal de eventos", pedir: "personal para eventos", trabajas: "en eventos", buscar: "personal de eventos", grupo: "Otros servicios",
    queHace: "Participa en tareas de servicio, montaje y desmontaje en eventos y celebraciones.",
    tareas: ["Montar y desmontar mesas, barras y estaciones.", "Servir comida y bebida durante el evento.", "Reponer y retirar vajilla.", "Dar apoyo donde lo pida la coordinación."],
    piden: ["Experiencia en servicio o en eventos.", "Disponibilidad para jornadas largas o nocturnas.", "Buena presencia y trato con los invitados."],
    turno: "Los turnos dependen del evento: suelen incluir el armado previo, el servicio y el desarme.",
    pregunta: { pregunta: "¿Puedo postularme sólo a eventos?", respuesta: "Sí. En tu perfil elegís los puestos en los que querés trabajar y recibís avisos de las búsquedas de esos puestos." },
  },
  maestranza: {
    slug: "maestranza-y-limpieza", nombre: "Maestranza y limpieza", etiqueta: "Maestranza y limpieza", pedir: "personal de maestranza y limpieza", trabajas: "en maestranza y limpieza", buscar: "personal de maestranza y limpieza", grupo: "Otros servicios",
    queHace: "Realiza tareas de limpieza, higiene y mantenimiento de los espacios del establecimiento.",
    tareas: ["Limpiar el salón, los baños y las áreas de servicio.", "Reponer insumos de limpieza y de baños.", "Mantener ordenados depósitos y accesos.", "Hacer la limpieza de apertura o de cierre."],
    piden: ["Prolijidad y cuidado con la higiene.", "Manejo de productos de limpieza.", "Puntualidad."],
    turno: "Muchos turnos son antes de la apertura o después del cierre, para dejar el local listo.",
    pregunta: { pregunta: "¿En qué horarios suelen ser los turnos de limpieza?", respuesta: `Muchos son antes de abrir o después de cerrar. ${HORARIO_EN_LA_PUBLICACION}` },
  },
};

export type PuestoPublico = DatosPuesto & { skill: WorkerSkill; pagina: PaginaPublica };

/** «de mozo» → «como mozo»; «en eventos» queda igual. Para «Si trabajás …». */
export function comoTrabajas(p: { trabajas: string }): string {
  return p.trabajas.replace(/^de /, "como ");
}

const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * La página de un puesto habla primero con quien trabaja (2026-12-17: la beta
 * capta trabajadores antes que locales) y después con el local, que es la
 * búsqueda de «{puesto} para hoy». Un solo puesto, una sola página: dos
 * páginas por puesto partirían la poca autoridad que tiene el sitio.
 */
function descripcionDePuesto(d: DatosPuesto): string {
  const base = `Trabajo ${d.trabajas} por turno en CABA: creá tu perfil gratis y postulate a turnos cerca tuyo.`;
  // Google corta cerca de los 155 caracteres: el plural largo se acorta.
  const conLocal = `${base} ¿Tenés un local? Encontrá ${d.buscar}.`;
  return conLocal.length <= 155 ? conLocal : `${base} ¿Tenés un local? Publicá tu turno.`;
}

function paginaDePuesto(d: DatosPuesto): PaginaPublica {
  return {
    ruta: `/puestos/${d.slug}`,
    nombre: d.nombre,
    titulo: `Trabajo ${d.trabajas} por turno en CABA | Oído`,
    descripcion: descripcionDePuesto(d),
    h1: `${d.nombre} por turno en CABA`,
    bajada: d.queHace,
    resumen: `En Oído, quienes trabajan ${comoTrabajas(d)} en la Ciudad de Buenos Aires crean su perfil gratis y se postulan a turnos de locales gastronómicos cercanos. Los locales publican el turno, eligen a quién sumar y pagan directamente, sin comisión.`,
    preguntas: [
      d.pregunta,
      {
        pregunta: `¿Cómo consigo ${d.pedir} para un turno?`,
        respuesta:
          "Publicá la búsqueda con la fecha, el horario y las condiciones. Recibirás postulaciones de trabajadores de tu zona para seleccionar al profesional que necesites.",
      },
      {
        pregunta: "¿Cuánto cuesta y cómo se paga?",
        respuesta:
          "Para quien trabaja, Oído es gratis. El local acuerda las condiciones y paga directamente al trabajador; Oído no cobra comisión por turno.",
      },
    ],
    principal: { label: `Quiero trabajar ${comoTrabajas(d)}`, href: ALTA_TRABAJO },
    secundario: { label: `Necesito ${d.pedir}`, href: ALTA_LOCAL },
  };
}

/** Los 20 puestos, en el orden de la app (`WORKER_SKILLS`). */
export const PUESTOS_PUBLICOS: PuestoPublico[] = WORKER_SKILLS.map((skill) => ({
  ...DATOS[skill],
  skill,
  pagina: paginaDePuesto(DATOS[skill]),
}));

export const GRUPOS: Grupo[] = ["Salón", "Barra", "Cocina", "Otros servicios"];

export function puestoPorSlug(slug: string): PuestoPublico | undefined {
  return PUESTOS_PUBLICOS.find((p) => p.slug === slug);
}

/** Los otros puestos del mismo grupo: los enlaces de «Otros puestos de …». */
export function puestosDelGrupo(p: PuestoPublico): PuestoPublico[] {
  return PUESTOS_PUBLICOS.filter((o) => o.grupo === p.grupo && o.slug !== p.slug);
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
    description: `${mayuscula(p.buscar)} para cubrir turnos en locales gastronómicos de CABA, sin comisión por turno. ${p.queHace}`,
    url: `${SITE_URL}${p.pagina.ruta}`,
    provider: { "@type": "Organization", "@id": ORGANIZACION_ID, name: "Oído", url: SITE_URL },
    areaServed: { "@type": "City", name: "Ciudad Autónoma de Buenos Aires" },
    audience: { "@type": "BusinessAudience", name: "Locales gastronómicos" },
  };
}

/**
 * `ItemList` de `/puestos`: los 20 puestos en orden, cada uno con su página.
 * Sin `Occupation`: Google lo usa con un sueldo estimado, y Oído no tiene
 * ese dato.
 */
export function listaDePuestos(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Puestos gastronómicos en Oído",
    numberOfItems: PUESTOS_PUBLICOS.length,
    itemListElement: PUESTOS_PUBLICOS.map((p, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: p.nombre,
      url: `${SITE_URL}${p.pagina.ruta}`,
    })),
  };
}

/**
 * Título (`absolute`, sin el « — Oído» de la plantilla: cada título ya dice
 * Oído o es una pregunta de búsqueda), descripción, canónica y vista previa.
 * Un `openGraph` o un `twitter` propio reemplaza el del layout: van con
 * `OG_COMUN` y `X_COMUN`, que traen la imagen.
 */
export function metadataDe(p: PaginaPublica): Metadata {
  return {
    title: { absolute: p.titulo },
    description: p.descripcion,
    alternates: { canonical: p.ruta },
    openGraph: { ...OG_COMUN, title: p.titulo, description: p.descripcion, url: p.ruta },
    twitter: { ...X_COMUN, title: p.titulo, description: p.descripcion },
  };
}
