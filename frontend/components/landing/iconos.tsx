import type { SVGProps } from "react";

/**
 * Íconos propios de la landing (2026-11-16). Sólo los que INFORMAN: los que
 * imitan lo que la persona ve en su teléfono (compartir de iOS, agregar, tres
 * puntos), el pin de ubicación, la estrella de calificación y, desde el
 * 2026-12-13, las cuatro redes del pie, dibujadas con el mismo trazo y no
 * con los logos de color de cada red. Los decorativos
 * se sacaron. Geometría recta como el filete: trazo 2, remates cuadrados,
 * uniones en ángulo, `currentColor`. La app sigue con Lucide
 * (`components/icons.tsx`); esto es sólo para la landing.
 *
 * Como los de la app: sin `aria-label` quedan ocultos a lectores de pantalla;
 * con `aria-label` (o `aria-hidden={false}`) se anuncian como imagen.
 */
type Props = Omit<SVGProps<SVGSVGElement>, "width" | "height"> & { size?: number; filled?: boolean };

function Base({ size = 20, filled, children, ...props }: Props & { children: React.ReactNode }) {
  const etiquetado = props["aria-label"] != null;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="square"
      strokeLinejoin="miter"
      role={etiquetado ? "img" : undefined}
      aria-hidden={etiquetado ? undefined : true}
      {...props}
    >
      {children}
    </svg>
  );
}

/** Compartir de iOS: caja abierta con una flecha que sube. */
export function IosShareIcon(props: Props) {
  return (
    <Base {...props}>
      <path d="M8 10H5V21H19V10H16" />
      <path d="M12 15V3M8 7L12 3L16 7" />
    </Base>
  );
}

/** Agregar a inicio: cuadrado con un más. */
export function SquarePlusIcon(props: Props) {
  return (
    <Base {...props}>
      <path d="M4 4H20V20H4Z" />
      <path d="M12 8V16M8 12H16" />
    </Base>
  );
}

/** Los tres puntos del menú de Chrome. */
export function MoreVerticalIcon(props: Props) {
  return (
    <Base {...props}>
      <path d="M12 4V6M12 11V13M12 18V20" />
    </Base>
  );
}

/** Pin de ubicación: escudo con punta hacia abajo y un cuadrado adentro. */
export function MapPinIcon(props: Props) {
  return (
    <Base {...props}>
      <path d="M12 22L4 11V3H20V11Z" />
      <path d="M10 7H14V11H10Z" />
    </Base>
  );
}

/** Estrella de calificación, de puntas rectas. Con `filled`, llena. */
export function StarIcon(props: Props) {
  return (
    <Base {...props}>
      <path d="M12 2.1L14.7 8.9L22 9.4L16.4 14L18.2 21.1L12 17.2L5.8 21.1L7.6 14L2 9.4L9.3 8.9Z" />
    </Base>
  );
}

/** Instagram: la cámara cuadrada, el lente y el visor. */
export function InstagramIcon(props: Props) {
  return (
    <Base {...props}>
      <path d="M3 3H21V21H3Z" />
      <circle cx="12" cy="12" r="4" />
      <path d="M17 6.5V7" />
    </Base>
  );
}

/** TikTok: la nota con su gancho. */
export function TikTokIcon(props: Props) {
  return (
    <Base {...props}>
      <path d="M14 3V15.5C14 17.4 12.4 19 10.5 19C8.6 19 7 17.4 7 15.5C7 13.6 8.6 12 10.5 12" />
      <path d="M14 3C14 5.8 16.2 8 19 8" />
    </Base>
  );
}

/** X: la cruz con un trazo cortado. */
export function XIcon(props: Props) {
  return (
    <Base {...props}>
      <path d="M4 4L20 20" />
      <path d="M20 4L13.6 10.4M10.4 13.6L4 20" />
    </Base>
  );
}

/** LinkedIn: «in» dentro del recuadro. */
export function LinkedInIcon(props: Props) {
  return (
    <Base {...props}>
      <path d="M3 3H21V21H3Z" />
      <path d="M8 10V17M8 7V7.5" />
      <path d="M12 17V10M12 13C12 11.3 13.3 10 15 10C16.7 10 17 11.3 17 13V17" />
    </Base>
  );
}
