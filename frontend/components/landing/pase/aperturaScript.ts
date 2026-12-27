/**
 * Corre en el HTML, antes de que la página se dibuje, y dice si va la apertura.
 *
 * Va cada vez que alguien abre o recarga la landing (Julieta, 2026-12-27; hasta
 * ese día, una vez por pestaña: en el celular la pestaña queda abierta días y
 * parecía que no salía más). Deja `data-con-apertura` en <html> y
 * `Apertura.tsx` lo gasta al empezar: volver a «/» desde otra pantalla no carga
 * el HTML de nuevo, así que no la repite.
 *
 * No va, y el telón ni aparece (`:root[data-sin-apertura]` en globals.css):
 * - si el link lleva a una sección («/#trabajar»);
 * - si se llega desde otra página de Oído con una carga entera. Al recargar, el
 *   navegador conserva de dónde se vino: por eso se mira que no sea una recarga;
 * - si hay una cuenta abierta en este teléfono: esa persona va a su inicio.
 *
 * Va en un archivo aparte, sin React, para que la página de servidor reciba el
 * texto y no una referencia (como `lib/instalar-script.ts`). `staffya_has_session`
 * es la marca de `lib/auth-context.tsx`.
 */
export const APERTURA_SCRIPT = `try{var c=(performance.getEntriesByType("navigation")[0]||{}).type,d=c==="navigate"&&document.referrer.indexOf(location.origin+"/")===0;document.documentElement.setAttribute(location.hash||d||localStorage.getItem("staffya_has_session")?"data-sin-apertura":"data-con-apertura","")}catch(e){}`;
