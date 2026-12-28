import type { Punto } from "./camara";
import { LEGAL_OWNER } from "@/lib/legal";

/**
 * Textos y ejemplos de la landing «Pase». Las personas, los locales y los
 * pagos son de ejemplo (inventados). La página no lo dice: Abril sacó el aviso
 * el 2026-12-21, Julieta lo volvió a poner en el pie el 2026-12-27 y Abril lo
 * sacó de nuevo el 2026-12-28 («no va»).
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
 * se leyó. Son pedidos sueltos, de otros locales: no son los turnos de `TURNOS`.
 */
export const PEDIDOS: Record<string, { dicho: string; partes: string[]; puesto: string; dia: string; horas: [desde: string, hasta: string]; pago: string }> = {
  mozo: { dicho: "Necesito un mozo hoy de 21 a 2, pago 70.000", partes: ["mozo", "hoy de 21 a 2", "70.000"], puesto: "Mozo", dia: "Hoy", horas: ["21", "2"], pago: "$70.000" },
  bartender: { dicho: "Busco bartender para el sábado de 21 a 3, pago 75.000", partes: ["bartender", "sábado de 21 a 3", "75.000"], puesto: "Bartender", dia: "Sábado", horas: ["21", "3"], pago: "$75.000" },
  bachero: { dicho: "Me falta un bachero el sábado de 19 a 24, pago 65.000", partes: ["bachero", "sábado de 19 a 24", "65.000"], puesto: "Bachero", dia: "Sábado", horas: ["19", "24"], pago: "$65.000" },
  barista: { dicho: "Necesito barista el domingo de 9 a 15, pago 48.000", partes: ["barista", "domingo de 9 a 15", "48.000"], puesto: "Barista", dia: "Domingo", horas: ["9", "15"], pago: "$48.000" },
  cocinero: { dicho: "Busco cocinero para el sábado de 18 a 1, pago 85.000", partes: ["cocinero", "sábado de 18 a 1", "85.000"], puesto: "Cocinero", dia: "Sábado", horas: ["18", "1"], pago: "$85.000" },
  runner: { dicho: "Me falta un runner el viernes de 20 a 1, pago 55.000", partes: ["runner", "viernes de 20 a 1", "55.000"], puesto: "Runner", dia: "Viernes", horas: ["20", "1"], pago: "$55.000" },
  cajera: { dicho: "Necesito una cajera el jueves de 19 a 24, pago 52.000", partes: ["cajera", "jueves de 19 a 24", "52.000"], puesto: "Cajera", dia: "Jueves", horas: ["19", "24"], pago: "$52.000" },
  moza: { dicho: "Busco una moza para el viernes de 20 a 1, pago 62.000", partes: ["moza", "viernes de 20 a 1", "62.000"], puesto: "Moza", dia: "Viernes", horas: ["20", "1"], pago: "$62.000" },
};
/** El primero, el que se escribe solo. */
export const PEDIDO = PEDIDOS[PUESTOS[0]].dicho;

/**
 * Los turnos publicados que pasan en las tarjetas de quien trabaja; `metros`, lo que hay que caminar hasta ahí. `ve` es
 * lo que muestra la tarjeta: una foto de `public/landing/pase/turnos/` (manos y lugares, recortes de las del inicio) o el
 * pago en grande sobre blanco o negro. Con foto va un puesto de un solo renglón: con dos, el de arriba no se lee.
 */
export const TURNOS = [
  { puesto: "Bartender", local: "Bar La Vasca", cuando: "Hoy, de 21 a 2 h", pago: "$70.000", metros: 440, ve: "coctelera" },
  { puesto: "Cajero/a", local: "Bar La Vasca", cuando: "Jueves, de 19 a 24 h", pago: "$52.000", metros: 440, ve: "blanco" },
  { puesto: "Barista", local: "Bar La Vasca", cuando: "Domingo, de 9 a 15 h", pago: "$48.000", metros: 440, ve: "capuchino" },
  { puesto: "Ayudante de barra", local: "Bar La Vasca", cuando: "Sábado, de 22 a 4 h", pago: "$60.000", metros: 440, ve: "negro" },
  { puesto: "Cocinero/a", local: "Bodegón El Remanso", cuando: "Sábado, de 18 a 1 h", pago: "$85.000", metros: 370, ve: "corte" },
  { puesto: "Mozo/a", local: "Bodegón El Remanso", cuando: "Hoy, de 21 a 1 h", pago: "$62.000", metros: 370, ve: "vasos" },
  { puesto: "Pizzero/a", local: "Cantina Don Ernesto", cuando: "Jueves, de 19 a 24 h", pago: "$72.000", metros: 330, ve: "pizza" },
];

/** Quienes se postulan. `foto` es un archivo de `public/landing/`. */
export const PERFILES = [
  { nombre: "Lucía M.", puesto: "Moza", metros: 440, nota: "4,9", turnos: 23, foto: "pase/cara-lucia" },
  { nombre: "Diego R.", puesto: "Mozo", metros: 330, nota: "4,7", turnos: 12, foto: "pase/cara-diego" },
  { nombre: "Julián S.", puesto: "Mozo", metros: 370, nota: "4,8", turnos: 9, foto: "pase/cara-julian" },
];

/**
 * Los tres caminos de `MapaEnVivo`, por las calles de Palermo y en las medidas de `barrio.json`. Terminan en la puerta de
 * tu bar; quien trabaja los hace al revés, desde donde está hasta el local. En el mismo orden que `LIBRES` y `CERCA`.
 */
export const CAMINOS: { puntos: Punto[]; metros: number; minutos: number; llega: string }[] = [
  {
    puntos: [[1087, 414], [962, 515], [896, 566], [885, 576], [875, 592], [869, 609], [872, 617], [872, 632], [870, 638], [864, 645], [949, 716], [935, 728], [886, 766], [822, 816]],
    metros: 440,
    minutos: 6,
    llega: "20:54",
  },
  { puntos: [[412, 1136], [532, 1042], [691, 918], [754, 868], [822, 816]], metros: 370, minutos: 5, llega: "20:53" },
  { puntos: [[456, 529], [575, 624], [699, 720], [822, 816]], metros: 330, minutos: 4, llega: "20:52" },
];
/**
 * Las tres personas del mosaico (`Problema`) que después caminan hasta tu bar (`MapaEnVivo`): los datos son los de
 * `PERFILES`. `foto`, un archivo de `public/landing/pase/`.
 */
export const LIBRES = [
  { nombre: "Lucía", nota: "4,9", foto: "cierre/lucia-moza" },
  { nombre: "Julián", nota: "4,8", foto: "cara-julian" },
  { nombre: "Diego", nota: "4,7", foto: "cierre/mozo" },
];
/** Del otro lado, los tres turnos de hoy cerca de quien trabaja. Todos de hoy: el mapa muestra que ya sale para ahí. */
export const CERCA = [
  { puesto: "Bartender", local: "Bar La Vasca", cuando: "Hoy, de 21 a 2 h", pago: "$70.000" },
  { puesto: "Mozo/a", local: "Bodegón El Remanso", cuando: "Hoy, de 21 a 1 h", pago: "$62.000" },
  { puesto: "Bachero/a", local: "Cantina Don Ernesto", cuando: "Hoy, de 21 a 2 h", pago: "$65.000" },
];

/** En cuadras, que es como se mide en Buenos Aires (una cuadra, unos 100 m). */
export const distancia = (m: number) => `a ${Math.max(1, Math.round(m / 100))} cuadras`;

export const ALTA_LOCAL = "/register?rol=comercio";
export const ALTA_TRABAJO = "/register?rol=trabajador";

/** El mail público de Oído: el mismo de Términos y Privacidad. */
export const MAIL = LEGAL_OWNER.email;
/** El WhatsApp de Oído (11 7299-5804, Julieta, 2026-12-13): abre el chat. */
export const WHATSAPP = "https://wa.me/5491172995804";
