/** Arranca la app de nuevo desde el inicio, con carga completa. Lo usa la
 * sesión cuando cambió de manos en otra pestaña: no queda nada de la cuenta
 * anterior en memoria, y el inicio lleva a cada cuenta a su pantalla (un
 * trabajador no queda parado en el panel del comercio, que era donde estaba
 * la pestaña). Está aparte para poder reemplazarla en los tests. */
export function restartAtHome(): void {
  window.location.replace("/");
}

/** Vuelve a cargar la pantalla en la que está la persona, con carga completa.
 * Lo usa el cartel de los Términos nuevos cuando el servidor había frenado
 * los pedidos de la pantalla de atrás: al aceptar, se piden todos de nuevo.
 * Aparte por lo mismo que `restartAtHome`. */
export function reloadCurrentPage(): void {
  window.location.reload();
}
