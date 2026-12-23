import { LEGAL_OWNER } from "@/lib/legal";

/**
 * Textos y ejemplos de la landing «Pase». Las personas, los locales y los
 * pagos son de ejemplo (inventados). Desde el 2026-12-21 la página no lo
 * dice a la vista (pedido de Abril).
 */

/** Los puestos que pasan por el título. */
export const PUESTOS = ["mozo", "bartender", "bachero", "barista", "cocinero", "runner", "cajera", "moza"];

/**
 * Las fotos del fondo del inicio (`public/landing/pase/oficios/`), dos por oficio: `-alta` (2:3) para el celular y
 * `-ancha` (16:9) desde 640 px. `brillo`, cuánto se apagan para que el título se lea. `alta` y `ancha` dicen dónde está
 * la cara, en fracciones de la foto: con eso `.pase-fondo img` la deja a la vista en cada pantalla. Al cambiar una
 * foto, volver a medirla.
 */
export const FOTOS_DE_OFICIO = [
  { foto: "mozo", brillo: 0.62, alta: { x: 0.49, y: 0.46 }, ancha: { x: 0.49 } },
  { foto: "bartender", brillo: 0.72, alta: { x: 0.52, y: 0.455 }, ancha: { x: 0.525 } },
  { foto: "bachero", brillo: 0.6, alta: { x: 0.47, y: 0.44 }, ancha: { x: 0.5 } },
  { foto: "barista", brillo: 0.7, alta: { x: 0.5, y: 0.47 }, ancha: { x: 0.5 } },
  { foto: "cocinero", brillo: 0.7, alta: { x: 0.54, y: 0.45 }, ancha: { x: 0.54 } },
  { foto: "moza", brillo: 0.7, alta: { x: 0.485, y: 0.51 }, ancha: { x: 0.5 } },
];
/** Qué foto acompaña a cada puesto del título: hay seis fotos para ocho puestos. */
export const FOTO_DEL_PUESTO: Record<string, string> = {
  mozo: "mozo",
  bartender: "bartender",
  bachero: "bachero",
  barista: "barista",
  cocinero: "cocinero",
  runner: "mozo",
  cajera: "barista",
  moza: "moza",
};

/**
 * El pedido de cada puesto del título, dicho como en el salón, y lo que sale
 * impreso en la comanda. `partes` son los tres datos que se subrayan cuando ya
 * se leyó. Los días y los pagos son los de `TURNOS`.
 */
export const PEDIDOS: Record<string, { dicho: string; partes: string[]; puesto: string; cuando: string; pago: string }> = {
  mozo: { dicho: "Necesito un mozo hoy de 21 a 2, pago 70.000", partes: ["mozo", "hoy de 21 a 2", "70.000"], puesto: "Mozo", cuando: "Hoy, de 21 a 2 h", pago: "$70.000" },
  bartender: { dicho: "Busco bartender para el sábado de 21 a 3, pago 75.000", partes: ["bartender", "sábado de 21 a 3", "75.000"], puesto: "Bartender", cuando: "Sábado, de 21 a 3 h", pago: "$75.000" },
  bachero: { dicho: "Me falta un bachero el sábado de 19 a 24, pago 65.000", partes: ["bachero", "sábado de 19 a 24", "65.000"], puesto: "Bachero", cuando: "Sábado, de 19 a 24 h", pago: "$65.000" },
  barista: { dicho: "Necesito barista el domingo de 9 a 15, pago 48.000", partes: ["barista", "domingo de 9 a 15", "48.000"], puesto: "Barista", cuando: "Domingo, de 9 a 15 h", pago: "$48.000" },
  cocinero: { dicho: "Busco cocinero para el sábado de 18 a 1, pago 85.000", partes: ["cocinero", "sábado de 18 a 1", "85.000"], puesto: "Cocinero", cuando: "Sábado, de 18 a 1 h", pago: "$85.000" },
  runner: { dicho: "Me falta un runner el viernes de 20 a 1, pago 55.000", partes: ["runner", "viernes de 20 a 1", "55.000"], puesto: "Runner", cuando: "Viernes, de 20 a 1 h", pago: "$55.000" },
  cajera: { dicho: "Necesito una cajera el jueves de 19 a 24, pago 52.000", partes: ["cajera", "jueves de 19 a 24", "52.000"], puesto: "Cajera", cuando: "Jueves, de 19 a 24 h", pago: "$52.000" },
  moza: { dicho: "Busco una moza para el viernes de 20 a 1, pago 62.000", partes: ["moza", "viernes de 20 a 1", "62.000"], puesto: "Moza", cuando: "Viernes, de 20 a 1 h", pago: "$62.000" },
};
/** El primero, el que se escribe solo. */
export const PEDIDO = PEDIDOS[PUESTOS[0]].dicho;

/**
 * Los turnos publicados que pasan en las tarjetas de quien trabaja; `metros`, lo que hay que caminar hasta ahí. `ve` es
 * lo que muestra la tarjeta: una foto de `public/landing/pase/turnos/` (manos y lugares, recortes de las del inicio), el pago en grande
 * sobre blanco o negro, o el mapa. Con foto va un puesto de un solo renglón: con dos, el de arriba no se lee.
 */
export const TURNOS = [
  { puesto: "Bartender", local: "Bar La Vasca", cuando: "Hoy, de 21 a 2 h", pago: "$70.000", metros: 400, ve: "coctelera" },
  { puesto: "Mozo/a", local: "Bodegón El Remanso", cuando: "Viernes, de 20 a 1 h", pago: "$62.000", metros: 300, ve: "vasos" },
  { puesto: "Bachero/a", local: "Cantina Don Ernesto", cuando: "Sábado, de 19 a 24 h", pago: "$65.000", metros: 500, ve: "bacha" },
  { puesto: "Barista", local: "Bar La Vasca", cuando: "Domingo, de 9 a 15 h", pago: "$48.000", metros: 400, ve: "capuchino" },
  { puesto: "Cocinero/a", local: "Bodegón El Remanso", cuando: "Sábado, de 18 a 1 h", pago: "$85.000", metros: 300, ve: "corte" },
  { puesto: "Cajero/a", local: "Bar La Vasca", cuando: "Jueves, de 19 a 24 h", pago: "$52.000", metros: 400, ve: "blanco" },
  { puesto: "Runner", local: "Cantina Don Ernesto", cuando: "Viernes, de 20 a 1 h", pago: "$55.000", metros: 500, ve: "tres-platos" },
  { puesto: "Parrillero/a", local: "Cantina Don Ernesto", cuando: "Domingo, de 11 a 17 h", pago: "$80.000", metros: 500, ve: "parrilla" },
  { puesto: "Recepcionista", local: "Bodegón El Remanso", cuando: "Hoy, de 20 a 1 h", pago: "$56.000", metros: 300, ve: "mapa" },
  { puesto: "Mozo/a", local: "Bar La Vasca", cuando: "Sábado, de 20 a 2 h", pago: "$68.000", metros: 400, ve: "mozo-platos" },
  { puesto: "Ayudante de barra", local: "Bar La Vasca", cuando: "Sábado, de 22 a 4 h", pago: "$60.000", metros: 400, ve: "negro" },
  { puesto: "Pizzero/a", local: "Cantina Don Ernesto", cuando: "Jueves, de 19 a 24 h", pago: "$72.000", metros: 500, ve: "pizza" },
  { puesto: "Ayudante de cocina", local: "Bodegón El Remanso", cuando: "Martes, de 18 a 24 h", pago: "$58.000", metros: 300, ve: "blanco" },
  { puesto: "Bartender", local: "Bodegón El Remanso", cuando: "Sábado, de 21 a 3 h", pago: "$75.000", metros: 300, ve: "hielo" },
];

/** `foto` es un archivo de `public/landing/`, con dónde está la cara y cuánto acercarla. */
export const PERFILES = [
  { nombre: "Lucía M.", puesto: "Moza", ella: true, metros: 400, nota: "4,9", turnos: 23, foto: "pase/cara-lucia" },
  { nombre: "Diego R.", puesto: "Mozo", ella: false, metros: 500, nota: "4,7", turnos: 12, foto: "pase/cara-diego" },
  { nombre: "Abril A.", puesto: "Bartender", ella: true, metros: 300, nota: null, turnos: 0, foto: "pase/cara-abril" },
  { nombre: "Julián S.", puesto: "Mozo", ella: false, metros: 500, nota: "4,8", turnos: 9, foto: "pase/cara-julian" },
];

/**
 * A quién llamar cuando falta alguien (`Problema`): cada persona contesta con un dato distinto, de los que muestra Oído.
 * `foto`, un archivo de `public/landing/pase/`. Los datos de Lucía, Diego y Julián son los de `PERFILES`.
 */
export const LIBRES = [
  { id: "lucia", nombre: "Lucía", puesto: "moza", dato: "a 4 cuadras", foto: "cierre/lucia-moza" },
  { id: "diego", nombre: "Diego", puesto: "mozo", dato: "12 turnos hechos", foto: "cierre/mozo" },
  { id: "julian", nombre: "Julián", puesto: "mozo", dato: "4,8 de puntaje", foto: "cara-julian" },
  { id: "abril", nombre: "Abril", puesto: "bartender", dato: "libre hoy", foto: "cierre/bartender" },
  { id: "sofia", nombre: "Sofía", puesto: "barista", dato: "DNI verificado", foto: "cierre/barista" },
  { id: "nahuel", nombre: "Nahuel", puesto: "bachero", dato: "31 turnos hechos", foto: "cierre/bachero" },
  { id: "raul", nombre: "Raúl", puesto: "cocinero", dato: "a 2 cuadras", foto: "cierre/cocinero" },
];

/** En cuadras, que es como se mide en Buenos Aires (una cuadra, unos 100 m). */
export const distancia = (m: number) => `a ${Math.max(1, Math.round(m / 100))} cuadras`;

export const ALTA_LOCAL = "/register?rol=comercio";
export const ALTA_TRABAJO = "/register?rol=trabajador";

/** El mail público de Oído: el mismo de Términos y Privacidad. */
export const MAIL = LEGAL_OWNER.email;
/** El WhatsApp de Oído (11 7299-5804, Julieta, 2026-12-13): abre el chat. */
export const WHATSAPP = "https://wa.me/5491172995804";
