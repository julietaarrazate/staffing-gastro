import { cn } from "@/lib/cn";

/**
 * El logotipo de Oído que mandó el diseñador (Juani Obregón, 2026-12-15): la
 * palabra «oido» en letra geométrica, con el pin del mapa como punto de la
 * «i». Los originales (SVG, PNG y WebP, en color, positivo y negativo) están
 * en `docs/design-system/marca/logotipo-2026-12/`; acá van sus dos trazos,
 * en un solo color, el que le da quien lo pone. `className` le da el alto o
 * el ancho. Con `decorativo` no se le anuncia al lector de pantalla (el pie
 * lo repite gigante, de adorno). Con `ondas` dibuja además los tres anillos
 * que salen de la punta del pin (los mueve `PinVivo`, estilos `.pase-pin*`).
 */
/** La punta del pin, donde toca la «i». */
const PUNTA = { x: 251.9, y: 96.7 };
const LETRAS =
  "M610.12,81.58c-54.35,0-96.11,34.5-107.26,79.84V25.6c0-4.94-3.99-8.92-8.92-8.92h-52.2c-4.94,0-8.92,3.99-8.92,8.92v85.1c-12.91-15.11-30.61-28.76-60.83-28.76-39.68,0-74.9,27.87-85.13,75.32v-37.75c0-5.41-4.1-9.79-9.16-9.79h-51.37c-5.06,0-9.16,4.37-9.16,9.79v41.11c-11.12-45.13-52.59-79.04-106.91-79.04C46.46,81.58,0,129.11,0,185.9v.74c0,56.78,46.11,103.6,109.53,103.6,54.64,0,96.44-34.5,107.62-79.84v65.26c0,5.41,4.1,9.79,9.16,9.79h51.37c5.06,0,9.16-4.37,9.16-9.79v-60.09c10.23,46.79,45.51,74.66,85.49,74.66,29.86,0,46.82-14.37,60.47-30.97v17.61c0,4.94,3.99,8.92,8.92,8.92h52.2c4.94,0,8.92-3.99,8.92-8.92v-65.71c11.12,45.12,52.53,79.06,106.52,79.06,64.16,0,110.62-47.56,110.62-104.35v-.71c0-56.78-46.11-103.6-109.88-103.6ZM152.27,186.64c0,23.97-16.57,44.23-42.03,44.23s-42.39-20.64-42.39-44.98v-.71c0-24.36,16.21-44.62,41.67-44.62s42.74,20.64,42.74,45.33v.74ZM434.29,186.28c0,26.53-18.09,45.33-40.93,45.33s-40.93-18.8-40.93-45.33v-.74c0-26.53,18.44-45.36,40.93-45.36s40.93,19.19,40.93,45.36v.74ZM652.15,186.64c0,23.97-16.6,44.23-42.03,44.23s-42.39-20.64-42.39-44.98v-.71c0-24.36,16.21-44.62,41.64-44.62s42.77,20.64,42.77,45.33v.74Z";
const PIN =
  "M229.34,70.72c5.86,8.84,12.46,17.25,17.76,23.68,2.5,3.03,7.14,3.03,9.64,0,6.84-8.24,13.33-16.81,19.1-25.82,5.77-8.98,13.8-22.34,13.3-33.26-.92-20.61-19.04-36.56-39.53-35.25-21.8,1.4-39.8,23.05-33.52,44.74,2.32,7.91,7.41,17.1,13.27,25.91ZM251.23,23.07c6.96,0,12.64,5.65,12.64,12.64s-5.68,12.64-12.64,12.64-12.64-5.68-12.64-12.64,5.65-12.64,12.64-12.64Z";

/** El pin del logotipo, suelto. La punta queda en el medio, abajo. */
export function Pin({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="213 0 77 97" fill="currentColor" className={className}>
      <path fillRule="evenodd" d={PIN} />
    </svg>
  );
}

export default function Isotipo({
  color,
  className = "h-10",
  decorativo = false,
  ondas = false,
}: {
  color: string;
  className?: string;
  decorativo?: boolean;
  ondas?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 720 290.25"
      role={decorativo ? undefined : "img"}
      aria-label={decorativo ? undefined : "Oído"}
      aria-hidden={decorativo ? true : undefined}
      fill="currentColor"
      className={cn("block transition-colors duration-300", className)}
      style={{ color }}
    >
      {ondas && (
        // Zona de toque más grande que el pin, para el dedo.
        <rect className="pase-pin-toque" x={PUNTA.x - 48} y={0} width={96} height={PUNTA.y + 14} fill="transparent" />
      )}
      {ondas &&
        ["golpe-1", "golpe-2"].map((onda) => (
          <circle
            key={onda}
            cx={PUNTA.x}
            cy={PUNTA.y}
            r={150}
            fill="none"
            stroke="currentColor"
            strokeWidth={3}
            vectorEffect="non-scaling-stroke"
            className={`pase-pin-onda pase-pin-onda-${onda}`}
          />
        ))}
      <path d={LETRAS} />
      <path d={PIN} className="pase-pin" />
    </svg>
  );
}
