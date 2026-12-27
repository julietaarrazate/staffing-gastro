import { useSyncExternalStore } from "react";

/** ¿Va la apertura? Lo decide `aperturaScript.ts` cuando la página se abre o se recarga. */
export function vaLaApertura() {
  return document.documentElement.hasAttribute("data-con-apertura");
}

/** Ya salió, o ya no va: volver a «/» desde otra pantalla no la repite. */
export function gastarLaApertura() {
  document.documentElement.removeAttribute("data-con-apertura");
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
