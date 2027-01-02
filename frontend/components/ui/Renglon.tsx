import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import estilos from "@/components/almanaque/almanaque.module.css";
import propios from "./renglon.module.css";

/** La lista de renglones, como «Próximos»: sin cajas, con un filete entre uno y otro. */
export function Renglones({ titulo, etiqueta, children }: { titulo?: string; etiqueta?: string; children: ReactNode }) {
  return (
    <section aria-label={etiqueta ?? titulo} className={estilos.proximos}>
      {titulo && <h2 className={propios.titulo}>{titulo}</h2>}
      <ul className={propios.lista}>{children}</ul>
    </section>
  );
}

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
  debajo,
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
  /** Del mismo renglón pero fuera de lo que se toca: ahí puede ir un enlace. */
  debajo?: ReactNode;
  onTocar?: () => void;
  href?: string;
  className?: string;
  "aria-label"?: string;
  "aria-haspopup"?: "dialog";
  "data-testid"?: string;
  /** Para un renglón sin acción al que hay que poder llevar el foco. */
  role?: "group";
  tabIndex?: -1;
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
      {debajo}
    </li>
  );
}

/** La llave de un renglón que se prende o se apaga. */
export function RenglonLlave({
  icono,
  titulo,
  detalle,
  nombre,
  puesta,
  onCambiar,
  apagada,
  verde = false,
}: {
  icono?: ReactNode;
  titulo: string;
  detalle?: string;
  /** Lo que se lee (contiene el texto visible). */
  nombre: string;
  puesta: boolean;
  onCambiar: (puesta: boolean) => void;
  apagada?: boolean;
  /** Prendida, en el verde de «disponible». */
  verde?: boolean;
}) {
  return (
    <li>
      <button
        type="button"
        role="switch"
        aria-checked={puesta}
        aria-label={nombre}
        disabled={apagada}
        onClick={() => onCambiar(!puesta)}
        className={propios.renglon}
      >
        {icono}
        <span className={propios.que}>
          <b>{titulo}</b>
          {detalle && <span className={propios.linea}>{detalle}</span>}
        </span>
        <span aria-hidden="true" data-verde={verde || undefined} className={propios.llave} />
      </button>
    </li>
  );
}

/** Un renglón con un dato corto que se escribe ahí mismo, a la derecha. */
export function RenglonCampo({
  icono,
  titulo,
  nombre,
  valor,
  onCambiar,
  placeholder,
  maxLength,
}: {
  icono?: ReactNode;
  titulo: string;
  /** Lo que se lee (contiene el texto visible). */
  nombre: string;
  valor: string;
  onCambiar: (valor: string) => void;
  placeholder?: string;
  maxLength?: number;
}) {
  return (
    <li>
      <label className={cn(propios.renglon, propios.conCampo, "foco-contenedor")}>
        {icono}
        <b className="text-fila font-bold">{titulo}</b>
        <input
          type="text"
          data-foco-contenedor
          aria-label={nombre}
          value={valor}
          onChange={(e) => onCambiar(e.target.value)}
          placeholder={placeholder}
          maxLength={maxLength}
          className="min-h-11 min-w-[min(7rem,100%)] flex-1 bg-transparent text-right text-sm text-ink placeholder:text-ink-soft"
        />
      </label>
    </li>
  );
}

/** El cuadradito de lo que todavía falta o se suma: el «+» de «Cargar vencimiento». */
export function CuadroMas() {
  return (
    <span aria-hidden="true" className={propios.mas}>
      +
    </span>
  );
}
