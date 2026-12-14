/**
 * Color de la barra del celular (`theme-color`), aparte de `lib/theme.tsx`
 * porque ése es un módulo de cliente y `app/layout.tsx` (servidor) también lo
 * necesita. Desde el 2026-12-14 (ADR-0039) es el negro de arriba de cada
 * pantalla, igual de día y de noche: la app, adentro, lleva la estética de la
 * landing «Pase» (antes, blanco como el encabezado y la noche azul en oscuro).
 */
export const THEME_COLOR_LIGHT = "#0a0a0a";
export const THEME_COLOR_DARK = "#0a0a0a";
