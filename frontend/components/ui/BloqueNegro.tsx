import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import estilos from "./piezas.module.css";

/**
 * El bloque pleno con la cifra (`docs/design-system/hecha-a-mano.md`): el
 * título en tiza y, abajo, lo que manda en la pantalla, enorme. Uno por
 * pantalla, y no repite el título de la cabecera.
 */
export default function BloqueNegro({
  titulo,
  accion,
  children,
  className,
  ...resto
}: {
  /** Va en tiza. Corto: una o dos palabras, o el nombre que puso la persona. */
  titulo?: ReactNode;
  /** A la derecha del título: un botón-ícono, una cifra chica. */
  accion?: ReactNode;
  children?: ReactNode;
  className?: string;
  "data-testid"?: string;
}) {
  return (
    <div className={cn(estilos.bloque, className)} {...resto}>
      {(titulo || accion) && (
        <div className={estilos.cabeza}>
          <div className={estilos.tiza}>{titulo}</div>
          {accion}
        </div>
      )}
      {children}
    </div>
  );
}

/** Las cifras del bloque, en fila y separadas por un filete. */
export function Cifras({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn(estilos.cifras, className)}>{children}</div>;
}

export function Cifra({
  valor,
  rotulo,
  ancha = false,
  testId,
}: {
  valor: ReactNode;
  rotulo: string;
  /** La que manda, cuando son varias: ocupa más lugar. */
  ancha?: boolean;
  testId?: string;
}) {
  return (
    <div className={cn(estilos.cifra, ancha && estilos.ancha)}>
      <div className={estilos.valor} data-testid={testId}>
        {valor}
      </div>
      <p className={estilos.rotulo}>{rotulo}</p>
    </div>
  );
}
