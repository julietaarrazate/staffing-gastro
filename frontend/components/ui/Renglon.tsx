import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import propios from "./renglon.module.css";

/**
 * Un renglón: el ícono, qué es, el detalle y, a la derecha, lo que importa (un
 * importe, una llave). Con `onTocar` es un botón que abre lo suyo; con `href`,
 * un enlace que lleva a otra pantalla.
 */
export default function Renglon({
  id,
  icono,
  titulo,
  detalle,
  pastilla,
  derecha,
  children,
  onTocar,
  href,
  className,
  ...aria
}: {
  id?: string;
  icono: ReactNode;
  titulo: ReactNode;
  detalle?: ReactNode;
  pastilla?: ReactNode;
  derecha?: ReactNode;
  /** Un aviso, debajo del detalle. */
  children?: ReactNode;
  onTocar?: () => void;
  href?: string;
  className?: string;
  "aria-label"?: string;
  "aria-haspopup"?: "dialog";
  "data-testid"?: string;
}) {
  const clases = cn(propios.renglon, className);
  const adentro = (
    <>
      {icono}
      <span className={propios.que}>
        <b>{titulo}</b>
        {detalle && <span className={propios.linea}> {detalle}</span>}
        {children}
      </span>
      {(derecha || pastilla) && (
        <span className={propios.derecha}>
          {derecha}
          {pastilla && <span className={propios.pastilla}> {pastilla}</span>}
        </span>
      )}
    </>
  );
  return (
    <li id={id}>
      {href ? (
        <Link {...aria} href={href} className={clases}>
          {adentro}
        </Link>
      ) : onTocar ? (
        <button
          type="button"
          {...aria}
          onClick={(e) => {
            // Safari no enfoca un botón al tocarlo: sin esto, al cerrar la hoja
            // el foco no vuelve al renglón.
            e.currentTarget.focus();
            onTocar();
          }}
          className={clases}
        >
          {adentro}
        </button>
      ) : (
        <div {...aria} className={clases}>
          {adentro}
        </div>
      )}
    </li>
  );
}
