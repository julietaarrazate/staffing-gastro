import { useSyncExternalStore } from "react";

/** Los dos lados de Oído: quien busca personal y quien quiere trabajar. */
export type Lado = "local" | "trabajo";

let lado: Lado = "local";
const oyentes = new Set<() => void>();

/** El lado que se está mirando. Lo eligen los dos botones de `MapaEnVivo`, y las tarjetas de `DosLados` arrancan por ese. */
export function elegirLado(cual: Lado) {
  if (cual === lado) return;
  lado = cual;
  oyentes.forEach((f) => f());
}

export function useLado() {
  return useSyncExternalStore<Lado>(
    (f) => {
      oyentes.add(f);
      return () => oyentes.delete(f);
    },
    () => lado,
    () => "local"
  );
}
