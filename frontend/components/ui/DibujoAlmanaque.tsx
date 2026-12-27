/**
 * El dibujo de «Nada en esta semana» (Panel del comercio y Mis turnos): una
 * hoja de almanaque apenas girada, con dos tildes ámbar y sus renglones, y
 * trazos ámbar alrededor. Lo pidió Julieta el 2026-11-28 sobre su captura de
 * referencia («combina colores, no es tan gris como la actual»). Sólo los tonos
 * de la app, por variables (`--dibujo-*` en `globals.css`) para que de noche la
 * hoja sea la tecla oscura y el trazo, celeste. Decorativo: el texto va al lado.
 */
export default function DibujoAlmanaque({ ancho = 128 }: { ancho?: number }) {
  // Al aparecer se arma solo: los renglones, los tildes y los trazos de alrededor se
  // dibujan en ese orden (`.trazo` en `globals.css`; Julieta, 2026-12-27). Con
  // «reducir movimiento» está armado desde el principio.
  const trazo = (orden: number) => ({
    className: "trazo",
    pathLength: 1,
    style: { "--orden": orden } as React.CSSProperties,
  });
  return (
    <svg
      aria-hidden
      focusable="false"
      width={ancho}
      height={Math.round(ancho * 0.8)}
      viewBox="0 0 120 96"
      fill="none"
      className="dibujo-almanaque"
    >
      {/* Los trazos de alrededor: tres arriba a la derecha, dos a la izquierda. */}
      <g stroke="var(--dibujo-ambar)" strokeWidth="3.5" strokeLinecap="round">
        <path d="M95 15 L101 6" {...trazo(5)} />
        <path d="M101 25 L111 21" {...trazo(6)} />
        <path d="M86 10 L87 3" {...trazo(4)} />
        <path d="M13 55 L22 53" {...trazo(5)} />
        <path d="M16 66 L24 61" {...trazo(6)} />
      </g>
      <path d="M19 44 L23 44" stroke="var(--dibujo-tinta)" strokeWidth="3" strokeLinecap="round" />
      <g transform="rotate(-7 61 52)">
        {/* La hoja, con su franja celeste arriba. */}
        <rect x="32" y="20" width="60" height="64" rx="10" fill="var(--dibujo-papel)" />
        <path d="M42 20 H82 A10 10 0 0 1 92 30 V36 H32 V30 A10 10 0 0 1 42 20 Z" fill="var(--dibujo-cielo)" />
        <rect x="32" y="20" width="60" height="64" rx="10" stroke="var(--dibujo-tinta)" strokeWidth="3" />
        <path d="M32 36 H92" stroke="var(--dibujo-tinta)" strokeWidth="3" />
        {/* Los dos aros que la sostienen. */}
        <rect x="45" y="12" width="7" height="15" rx="3.5" fill="var(--dibujo-papel)" stroke="var(--dibujo-tinta)" strokeWidth="3" />
        <rect x="72" y="12" width="7" height="15" rx="3.5" fill="var(--dibujo-papel)" stroke="var(--dibujo-tinta)" strokeWidth="3" />
        {/* Dos tildes ámbar con sus renglones. */}
        <g strokeLinecap="round" strokeLinejoin="round">
          <path d="M41 50 L45.5 54.5 L53 46" {...trazo(0)} stroke="var(--dibujo-ambar)" strokeWidth="3.5" />
          <path d="M59 50 H82" {...trazo(1)} stroke="var(--dibujo-tinta)" strokeWidth="3" />
          <path d="M41 66 L45.5 70.5 L53 62" {...trazo(2)} stroke="var(--dibujo-ambar)" strokeWidth="3.5" />
          <path d="M59 66 H76" {...trazo(3)} stroke="var(--dibujo-tinta)" strokeWidth="3" />
        </g>
      </g>
    </svg>
  );
}
