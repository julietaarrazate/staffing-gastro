import { useSyncExternalStore } from "react";

/** El ancho desde el que Tailwind pone `lg:` (1024 px): la compu. */
const COMPU = "(min-width: 1024px)";

// Sin `matchMedia` (jsdom en los tests, navegadores muy viejos) es el celular.
function suscribir(avisar: () => void) {
  const mq = typeof window.matchMedia === "function" ? window.matchMedia(COMPU) : null;
  mq?.addEventListener("change", avisar);
  return () => mq?.removeEventListener("change", avisar);
}

/**
 * `true` en la compu (desde `lg`). Para lo que no se resuelve con clases: una
 * pantalla que en la compu muestra OTRA cosa (la lista con la ficha al lado) y
 * no la misma más ancha. En el servidor y en la primera pintura es `false`
 * (el celular), así que sólo sirve para pantallas que cargan sus datos del
 * lado del cliente.
 */
export function useEsCompu(): boolean {
  return useSyncExternalStore(
    suscribir,
    () => typeof window.matchMedia === "function" && window.matchMedia(COMPU).matches,
    () => false
  );
}

/** Por debajo del `md:` de Tailwind (768 px): el celular. */
const CELULAR = "(max-width: 767.98px)";

function suscribirCelular(avisar: () => void) {
  const mq = typeof window.matchMedia === "function" ? window.matchMedia(CELULAR) : null;
  mq?.addEventListener("change", avisar);
  return () => mq?.removeEventListener("change", avisar);
}

/**
 * `true` en el celular (menos de 768 px). Lo mismo que `useEsCompu`, para las
 * pantallas que muestran OTRA cosa en el celular (no la misma más angosta).
 * Sin `matchMedia` (jsdom) es `false`; en el servidor, también.
 */
export function useEsCelular(): boolean {
  return useSyncExternalStore(
    suscribirCelular,
    () => typeof window.matchMedia === "function" && window.matchMedia(CELULAR).matches,
    () => false
  );
}
