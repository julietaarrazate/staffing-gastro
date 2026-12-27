import { mesCorto, numeroDeDia } from "@/lib/cuando";
import estilos from "./hojita.module.css";

/** El día como una hoja de almanaque. Sin día elegido queda en blanco: el texto
 *  de al lado dice la fecha (la hoja no se lee). */
export default function HojitaFecha({ dia }: { dia: string }) {
  return (
    <span aria-hidden="true" data-testid="hojita" className={estilos.hojita}>
      <span className={estilos.mes}>{dia ? mesCorto(dia) : "DÍA"}</span>
      <span className={estilos.numero}>{dia ? numeroDeDia(dia) : "?"}</span>
    </span>
  );
}
