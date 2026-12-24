// Los datos de navegación interna de Next (los pedidos RSC, que llevan la
// cabecera `rsc`) siempre se consultan al servidor antes de usar lo guardado.
//
// Por qué hace falta si el Worker ya manda `private, no-cache`
// (`cloudflare/paginas-al-dia.mjs`): esa regla vale para lo que se guarda desde
// el 2026-12-21. Lo que un navegador guardó antes conserva el permiso con que
// salió (`stale-while-revalidate` de 30 días), y lo usa sin preguntar. Next
// descarta esa respuesta por ser de otro build, pero recién después de leerla, y
// al leerla ya cargó los archivos de código viejos que nombra: la app nueva
// queda con módulos viejos y se rompe con `(0 , l.D) is not a function` aunque
// la página esté recién cargada (Sentry STAFFYA-BACKEND-W, 2026-12-24).
// Reproducido con dos versiones reales:
// docs/historial/2026-12-24-copias-viejas-en-el-navegador.md.
//
// `no-cache` y no `no-store`: el navegador puede guardar, pero pregunta siempre.
// No suma pedidos: con la regla del Worker ya preguntaba en cada navegación.

/** El mismo pedido, con «consultá siempre» si es un dato de navegación de Next
 * que no trae su propia regla. Todo lo demás queda igual. */
export function conNavegacionAlDia(init: RequestInit | undefined): RequestInit | undefined {
  if (!init?.headers || init.cache) return init;
  return new Headers(init.headers).has("rsc") ? { ...init, cache: "no-cache" } : init;
}

/** Lo instala `instrumentation-client.ts`, que corre antes de que Next haga el
 * primer pedido de navegación. */
export function instalarNavegacionAlDia(ventana: Pick<Window, "fetch"> = window): void {
  const original = ventana.fetch;
  ventana.fetch = function fetchAlDia(input, init) {
    return original.call(ventana as Window, input, conNavegacionAlDia(init));
  } as typeof fetch;
}
