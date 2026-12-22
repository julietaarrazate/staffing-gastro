import { LEGAL_OWNER } from "@/lib/legal";

/**
 * Textos y ejemplos de la landing «Pase». Las personas, los locales y los
 * pagos son de ejemplo (inventados). Desde el 2026-12-21 la página no lo
 * dice a la vista (pedido de Abril).
 */

/** Los puestos que pasan por el título. */
export const PUESTOS = ["mozo", "bartender", "bachero", "barista", "cocinero", "runner", "cajera", "moza"];

/** Las fotos del fondo del inicio (`public/landing/pase/oficios/`): cuánto se apaga cada una para que el título se lea y qué parte queda a la vista cuando se recorta. */
export const FOTOS_DE_OFICIO = [
  { foto: "mozo", brillo: 0.5, encuadre: "50% 40%" },
  { foto: "bartender", brillo: 0.95, encuadre: "50% 20%" },
  { foto: "barista", brillo: 0.5, encuadre: "50% 75%" },
  { foto: "cocinero", brillo: 0.6, encuadre: "50% 16%" },
];
/** Qué foto acompaña a cada puesto del título: hay cuatro fotos para ocho puestos. */
export const FOTO_DEL_PUESTO: Record<string, string> = {
  mozo: "mozo",
  bartender: "bartender",
  bachero: "cocinero",
  barista: "barista",
  cocinero: "cocinero",
  runner: "mozo",
  cajera: "barista",
  moza: "mozo",
};

/** El pedido que se escribe solo en la comandera, dicho como en el salón. */
export const PEDIDO = "Necesito un mozo hoy de 21 a 2, pago 70.000";
/** Los tres datos del pedido que se subrayan cuando ya se leyó. */
export const PEDIDO_PARTES = ["mozo", "hoy de 21 a 2", "70.000"];

/**
 * Los turnos publicados que pasan en las tarjetas de quien trabaja; `metros`, lo que hay que caminar hasta ahí. `ve` es
 * lo que muestra la tarjeta: una foto de `public/landing/pase/turnos/` (manos y objetos, sin caras), el pago en grande
 * sobre blanco o negro, o el mapa. Con foto va un puesto de un solo renglón: con dos, el de arriba no se lee.
 */
export const TURNOS = [
  { puesto: "Bartender", local: "Bar La Vasca", cuando: "Hoy, de 21 a 2 h", pago: "$70.000", metros: 400, ve: "trago" },
  { puesto: "Mozo/a", local: "Bodegón El Remanso", cuando: "Viernes, de 20 a 1 h", pago: "$62.000", metros: 300, ve: "copas" },
  { puesto: "Bachero/a", local: "Cantina Don Ernesto", cuando: "Sábado, de 19 a 24 h", pago: "$65.000", metros: 500, ve: "negro" },
  { puesto: "Barista", local: "Bar La Vasca", cuando: "Domingo, de 9 a 15 h", pago: "$48.000", metros: 400, ve: "cafe" },
  { puesto: "Cocinero/a", local: "Bodegón El Remanso", cuando: "Sábado, de 18 a 1 h", pago: "$85.000", metros: 300, ve: "platos" },
  { puesto: "Cajero/a", local: "Bar La Vasca", cuando: "Jueves, de 19 a 24 h", pago: "$52.000", metros: 400, ve: "blanco" },
  { puesto: "Runner", local: "Cantina Don Ernesto", cuando: "Viernes, de 20 a 1 h", pago: "$55.000", metros: 500, ve: "bandeja" },
  { puesto: "Parrillero/a", local: "Cantina Don Ernesto", cuando: "Domingo, de 11 a 17 h", pago: "$80.000", metros: 500, ve: "riel" },
  { puesto: "Recepcionista", local: "Bodegón El Remanso", cuando: "Hoy, de 20 a 1 h", pago: "$56.000", metros: 300, ve: "mapa" },
  { puesto: "Mozo/a", local: "Bar La Vasca", cuando: "Sábado, de 20 a 2 h", pago: "$68.000", metros: 400, ve: "tragos" },
  { puesto: "Ayudante de barra", local: "Bar La Vasca", cuando: "Sábado, de 22 a 4 h", pago: "$60.000", metros: 400, ve: "negro" },
  { puesto: "Pizzero/a", local: "Cantina Don Ernesto", cuando: "Jueves, de 19 a 24 h", pago: "$72.000", metros: 500, ve: "pase" },
  { puesto: "Ayudante de cocina", local: "Bodegón El Remanso", cuando: "Martes, de 18 a 24 h", pago: "$58.000", metros: 300, ve: "blanco" },
  { puesto: "Bartender", local: "Bodegón El Remanso", cuando: "Sábado, de 21 a 3 h", pago: "$75.000", metros: 300, ve: "trago" },
];

/** `foto` es un archivo de `public/landing/`, con dónde está la cara y cuánto acercarla. */
export const PERFILES = [
  { nombre: "Lucía M.", puesto: "Moza", ella: true, metros: 400, nota: "4,9", turnos: 23, foto: "pase/retrato-lucia" },
  { nombre: "Diego R.", puesto: "Mozo", ella: false, metros: 500, nota: "4,7", turnos: 12, foto: "pase/retrato-diego" },
  { nombre: "Abril A.", puesto: "Bartender", ella: true, metros: 300, nota: null, turnos: 0, foto: "pase/retrato-abril" },
  { nombre: "Julián S.", puesto: "Mozo", ella: false, metros: 500, nota: "4,8", turnos: 9, foto: "pase/retrato-julian" },
];

/** En cuadras, que es como se mide en Buenos Aires (una cuadra, unos 100 m). */
export const distancia = (m: number) => `a ${Math.max(1, Math.round(m / 100))} cuadras`;

export const ALTA_LOCAL = "/register?rol=comercio";
export const ALTA_TRABAJO = "/register?rol=trabajador";

/** El mail público de Oído: el mismo de Términos y Privacidad. */
export const MAIL = LEGAL_OWNER.email;
/** El WhatsApp de Oído (11 7299-5804, Julieta, 2026-12-13): abre el chat. */
export const WHATSAPP = "https://wa.me/5491172995804";
