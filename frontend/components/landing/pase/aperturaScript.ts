/** Dónde queda anotado que la apertura ya se vio: dura lo que dura la pestaña. */
export const CLAVE_APERTURA = "oido-apertura";

/**
 * Corre en el HTML, antes de que la página se dibuje: si la apertura ya se vio
 * en esta visita, o el link lleva a una sección («/#trabajar»), el telón ni
 * aparece (`:root[data-sin-apertura]` en globals.css). Sin esto se vería el
 * telón un instante en cada recarga.
 *
 * Va en un archivo aparte, sin React, para que la página de servidor reciba el
 * texto y no una referencia (como `lib/instalar-script.ts`).
 */
export const APERTURA_SCRIPT = `try{if(sessionStorage.getItem("${CLAVE_APERTURA}")||location.hash)document.documentElement.setAttribute("data-sin-apertura","")}catch(e){}`;
