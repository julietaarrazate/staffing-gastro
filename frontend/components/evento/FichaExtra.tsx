import type { ReactNode } from "react";
import { CheckIcon } from "@/components/icons";
import estilos from "./evento.module.css";

/** Un sí o no del evento, como ficha: puesta, en verde y con tilde. */
export default function FichaExtra({
  texto,
  nombre,
  icono,
  puesta,
  onCambiar,
}: {
  texto: string;
  /** Lo que se lee (contiene el texto visible). */
  nombre: string;
  icono: ReactNode;
  puesta: boolean;
  onCambiar: (puesta: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={puesta}
      aria-label={nombre}
      onClick={() => onCambiar(!puesta)}
      className={estilos.marca}
    >
      <span aria-hidden="true">{icono}</span>
      {texto}
      {puesta && (
        <span aria-hidden="true" data-testid="tilde" className={estilos.tilde}>
          <CheckIcon size={12} strokeWidth={3.6} />
        </span>
      )}
    </button>
  );
}
