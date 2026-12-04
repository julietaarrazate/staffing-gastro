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
 * - `Logo` (default): la palabra «oído» en Shrikhand, la letra de la marca:
 *   plana en azul hondo (celeste en oscuro), como el encabezado de la landing.
 *   Sobre el cielo (`sobreCielo`, desde el 2026-11-28) va en crema con borde y
 *   relieve azul hondo (`.marca-crema`). Sin la palabra, el ícono chico.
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

export default function Logo({
  size = 28,
  withWordmark = true,
  sobreCielo = false,
}: {
  size?: number;
  withWordmark?: boolean;
  /** Sobre el cielo de una pantalla: la letra crema con borde azul hondo
   *  (`.marca-crema`) en vez del azul hondo plano. */
  sobreCielo?: boolean;
}) {
  if (!withWordmark) return <LogoMark size={size} />;
  return (
    <span
      role="img"
      aria-label="Oído"
      className={`inline-block font-oido leading-none ${sobreCielo ? "marca-crema" : "text-primary-text"}`}
      style={{ fontSize: Math.round(size * 0.93), paddingTop: Math.round(size * 0.08) }}
    >
      oído
    </span>
  );
}
