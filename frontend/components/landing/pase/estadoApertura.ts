import { useSyncExternalStore } from "react";
import { CLAVE_APERTURA } from "./aperturaScript";

/** ¿Ya se vio en esta visita, o el link lleva directo a una sección? */
export function yaSeVio() {
  try {
    return Boolean(sessionStorage.getItem(CLAVE_APERTURA)) || Boolean(location.hash);
  } catch {
    return false;
  }
}

export function anotarQueSeVio() {
  try {
    sessionStorage.setItem(CLAVE_APERTURA, "1");
  } catch {
    // Sin almacenamiento (modo privado estricto): la próxima carga la repite.
  }
}

let abierta = false;
const oyentes = new Set<() => void>();

/** La página ya se ve: arranca lo que espera a la apertura (la comanda, la palabra del título). */
export function avisarAbierta() {
  if (abierta) return;
  abierta = true;
  oyentes.forEach((f) => f());
}

/** ¿Ya se ve la página? En el servidor y hasta que termina la apertura, no. */
export function useAbierta() {
  return useSyncExternalStore(
    (f) => {
      oyentes.add(f);
      return () => oyentes.delete(f);
    },
    () => abierta,
    () => false
  );
}
