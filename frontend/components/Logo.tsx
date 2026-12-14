/**
 * Marca Oído (ver docs/design-system/marca-hoy.md):
 *
 * - `LogoGlyph`: la silueta de un color del isotipo (la palabra «oído»
 *   geométrica con su cinta, `public/logo-figure.svg`), sin fondo, teñida del
 *   color pedido con una máscara CSS. La usan EmptyState, OidoLoader y los
 *   avisos de página. De menos de 24 px va la «o» sola con su cinta
 *   (`public/logo-o.svg`). Desde el 2026-11-29; antes fue el pinche con la
 *   comanda y, hasta el 2026-11-17, la mano ahuecada sobre la oreja.
 * - `LogoMark`: el ícono chico (la «o» con su cinta sobre el cielo,
 *   `public/logo-mark-chico.svg`). El ícono grande, con la palabra entera
 *   (`public/logo-mark.svg`), es el de la app en el celular
 *   (`scripts/build-icons.mjs`). Los vectores los escribe
 *   `scripts/build-isotipo-oido.py`.
 * - `Logo` (default): el «oído» escrito a mano, con el pin en lugar del punto
 *   de la «í»: el mismo de la landing, las pantallas de acceso, los mails y el
 *   ícono de la app (desde el 2026-12-14; antes, la palabra en Shrikhand). Es
 *   una silueta (`public/landing/isotipo-crema.webp`) teñida del color de la
 *   letra: tinta sobre lo claro y blanco sobre lo negro (`sobreCielo` y las
 *   barras negras). Sin la palabra, el ícono chico.
 */
export function LogoGlyph({ size = 28, color = "#fff" }: { size?: number; color?: string }) {
  // Por debajo de 24 px la palabra entera no se lee: va la «o» sola con su cinta.
  const chica = size < 24;
  const mascara = `url(${chica ? "/logo-o.svg" : "/logo-figure.svg"})`;
  // La palabra es apaisada (`logo-figure.svg` va recortado a ella, casi el
  // doble de ancha que alta): su caja es más ancha que alta, para que no quede
  // chiquita adentro de un cuadrado.
  const ancho = chica ? size : Math.round(size * 1.6);
  return (
    <span
      role="img"
      aria-label="Oído"
      style={{
        display: "inline-block",
        width: ancho,
        height: size,
        backgroundColor: color,
        WebkitMaskImage: mascara,
        maskImage: mascara,
        WebkitMaskSize: "contain",
        maskSize: "contain",
        WebkitMaskRepeat: "no-repeat",
        maskRepeat: "no-repeat",
        WebkitMaskPosition: "center",
        maskPosition: "center",
      }}
    />
  );
}

export function LogoMark({ size = 28 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element -- ícono chico (≤48px), no amerita next/image
  return <img src="/logo-mark-chico.svg" width={size} height={size} alt="Oído" />;
}

/** La silueta del «oído» escrito a mano (600 × 393). */
const FIRMA = "url(/landing/isotipo-crema.webp) center / contain no-repeat";

export default function Logo({
  size = 28,
  withWordmark = true,
  sobreCielo = false,
}: {
  size?: number;
  withWordmark?: boolean;
  /** Sobre el cielo de una pantalla (negro): la firma va en blanco
   *  (`.marca-firma-cielo`) en vez de la tinta. */
  sobreCielo?: boolean;
}) {
  if (!withWordmark) return <LogoMark size={size} />;
  // La firma es más alta que ancha comparada con la palabra de antes: se
  // dibuja a 1,45 veces `size` para que se lea, y los márgenes negativos dejan
  // su caja en `size`, así la barra y el cielo no cambian de alto.
  const alto = Math.round(size * 1.45);
  const sobra = (alto - size) / 2;
  return (
    <span
      role="img"
      aria-label="Oído"
      className={`marca-firma inline-block flex-none align-middle ${sobreCielo ? "marca-firma-cielo" : "text-primary-text"}`}
      style={{
        height: alto,
        aspectRatio: "600 / 393",
        marginBlock: -sobra,
        backgroundColor: "currentColor",
        mask: FIRMA,
        WebkitMask: FIRMA,
      }}
    />
  );
}
