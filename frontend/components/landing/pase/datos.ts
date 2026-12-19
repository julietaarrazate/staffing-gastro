import { LEGAL_OWNER } from "@/lib/legal";

/**
 * Textos y ejemplos de la landing «Pase». Las personas, los locales y los
 * pagos son de ejemplo (inventados), y la página lo dice con el rótulo
 * «Ejemplo» al lado de cada lista.
 */

/** Los puestos que pasan por el título y por la cinta de quien trabaja. */
export const PUESTOS = ["mozo", "bartender", "bachero", "barista", "cocinero", "runner", "cajera", "moza"];

/** El pedido que se escribe solo en la comandera, dicho como en el salón. */
export const PEDIDO = "Necesito un mozo hoy de 21 a 2, pago 70.000";
/** Los tres datos del pedido que se subrayan cuando ya se leyó. */
export const PEDIDO_PARTES = ["mozo", "hoy de 21 a 2", "70.000"];

/** La foto de «tu bar» en el plano de quien busca personal. */
export const TU_BAR = { foto: "bar2" };

/** `foto` es un archivo de `public/landing/` (en las personas, con dónde está la cara y cuánto acercarla). `local` es el nombre corto que va en el plano; `metros`, lo que hay que caminar hasta ahí. */
export const TURNOS = [
  { puesto: "Bartender", local: "La Vasca", donde: "Bar La Vasca · Hoy, de 21 a 2 h", pago: "$70.000", metros: 400, foto: "bar3" },
  { puesto: "Mozo/a", local: "El Remanso", donde: "Bodegón El Remanso · Viernes, de 20 a 1 h", pago: "$62.000", metros: 300, foto: "cocina1" },
  { puesto: "Bachero/a", local: "Don Ernesto", donde: "Cantina Don Ernesto · Sábado, de 19 a 24 h", pago: "$65.000", metros: 500, foto: "cocina3" },
];

export const PERFILES = [
  { nombre: "Lucía M.", puesto: "Moza", metros: 400, nota: "4,9", turnos: 23, foto: "barista1", cara: "30% 12%", zoom: 1.45 },
  { nombre: "Diego R.", puesto: "Mozo", metros: 500, nota: "4,7", turnos: 12, foto: "bar3", cara: "84% 34%", zoom: 2.6 },
  { nombre: "Camila P.", puesto: "Moza", metros: 300, nota: null, turnos: 0, foto: "cocinera", cara: "34% 24%", zoom: 2.1 },
  { nombre: "Julián S.", puesto: "Mozo", metros: 500, nota: "4,8", turnos: 9, foto: "mozo3", cara: "50% 22%", zoom: 1.5 },
];

/** En cuadras, que es como se mide en Buenos Aires (una cuadra, unos 100 m). */
export const distancia = (m: number) => `a ${Math.max(1, Math.round(m / 100))} cuadras`;

/**
 * Qué pasa al tocar un botón mientras Oído abre barrio por barrio. En
 * positivo, con las palabras de las preguntas frecuentes (Julieta,
 * 2026-12-13: «nunca hay que poner que no»).
 */
export const AVISO = "Abrimos barrio por barrio. Creá tu cuenta ahora y te avisamos el día del arranque.";

export const ALTA_LOCAL = "/register?rol=comercio";
export const ALTA_TRABAJO = "/register?rol=trabajador";

/** El mail público de Oído: el mismo de Términos y Privacidad. */
export const MAIL = LEGAL_OWNER.email;
/** El WhatsApp de Oído (11 7299-5804, Julieta, 2026-12-13): abre el chat. */
export const WHATSAPP = "https://wa.me/5491172995804";
