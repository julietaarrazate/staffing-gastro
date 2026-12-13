/**
 * La paleta de la landing (ADR-0036).
 *
 * - `"tinta"` (desde el 2026-12-13): azul tinta, blanco de mesa de mármol,
 *   tomate, azul lapicera y tinta casi negra, con el isotipo escrito a mano
 *   en el encabezado y el pie.
 * - `"celeste"` (2026-10-18 a 2026-12-13): celeste y blanco con el ámbar,
 *   las nubes y el «oído» fileteado.
 *
 * Volver a la celeste es cambiar esta palabra: sus estilos siguen enteros en
 * `app/globals.css` y los de la tinta sólo se aplican con
 * `data-palette="tinta"`. La app no usa esta constante.
 */
export const PALETA_LANDING: "tinta" | "celeste" = "tinta";
