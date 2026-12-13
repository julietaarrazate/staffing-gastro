/**
 * Cuál de las landings se ve en «/» (ADR-0037).
 *
 * - `./pase/LandingPase` (desde el 2026-12-13 por la noche): la negra, con
 *   el título en tiza y la foto del riel de comandas.
 * - `./LandingCorta`: la anterior, con la paleta que diga `paleta.ts`
 *   («tinta», azul, o «celeste»).
 *
 * Volver a la anterior es cambiar la línea de abajo por
 * `export { default } from "./LandingCorta";`. Es una línea y no una
 * condición a propósito: así la landing que no se ve tampoco se descarga
 * (ni su código ni sus letras, que si no se precargarían igual).
 */
export { default } from "./pase/LandingPase";
