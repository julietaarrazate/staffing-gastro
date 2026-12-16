/**
 * Dominio público de Oído — la única fuente para URLs absolutas (Open Graph,
 * sitemap, robots, fallback del link compartible de un turno).
 *
 * Estaba escrito a mano en cuatro lugares como `staffya.com.ar`, un dominio
 * que no existe (no resuelve en DNS): toda vista previa de un link compartido
 * pedía su imagen a ese host y el sitemap le anunciaba a Google URLs
 * muertas. El dominio real es `oido.com.ar` (conectado el 2026-09-08).
 *
 * Va con `www.` porque en Vercel `oido.com.ar` redirige (308) a
 * `www.oido.com.ar`: con el host sin `www`, la imagen de la vista previa se
 * pedía a una URL que primero redirigía, y no todos los lectores de links
 * (WhatsApp entre ellos) siguen ese salto igual de bien.
 */
export const SITE_HOST = "www.oido.com.ar";
export const SITE_URL = `https://${SITE_HOST}`;

/**
 * Versión del dibujo de los íconos (pestaña, Apple y app instalada). Los
 * navegadores guardan el ícono de la pestaña por dirección y pueden tardar
 * semanas en volver a pedirlo: con el archivo cambiado y la dirección igual,
 * seguía viéndose el celeste viejo (Abril, 2026-12-14). Va la fecha del
 * dibujo vigente; **cuando cambie el ícono, cambiar esta fecha**.
 */
export const ICONO_V = "?v=2026-12-15";
