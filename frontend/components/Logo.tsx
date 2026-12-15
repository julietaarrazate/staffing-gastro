/**
 * Marca Oído (ver docs/design-system/marca-hoy.md):
 *
 * - `LogoGlyph`: la silueta de un color del logotipo (`public/logo-oido.svg`),
 *   sin fondo, teñida del color pedido con una máscara CSS. La usan
 *   EmptyState, OidoLoader y los avisos de página. Desde el 2026-12-15 es el
 *   logotipo del diseñador; antes, la palabra geométrica con su cinta
 *   (`public/logo-figure.svg`). De menos de 24 px la palabra no se lee: sigue
 *   la «o» sola con su cinta (`public/logo-o.svg`), hasta tener un símbolo
 *   del logotipo nuevo.
 * - `LogoMark`: el ícono chico (la «o» con su cinta sobre el cielo,
 *   `public/logo-mark-chico.svg`). El ícono grande, con la palabra entera
 *   (`public/logo-mark.svg`), es el de la app en el celular
 *   (`scripts/build-icons.mjs`). Los vectores los escribe
 *   `scripts/build-isotipo-oido.py`.
 * - `Logo` (default): el logotipo del diseñador (Juani Obregón, 2026-12-15):
 *   la palabra «oido» geométrica con el pin del mapa como punto de la «i»; el
 *   mismo de la landing y del ícono de la app (del 2026-12-14 al 15 fue el
 *   «oído» escrito a mano, que queda en los mails y en `/historia`). Es una
 *   silueta (`public/logo-oido.svg`, los mismos trazos que
 *   `landing/pase/Isotipo.tsx`) teñida del color de la marca (`.marca-firma`
 *   en `globals.css`): tomate en la versión clara y blanco en la oscura. Sin
 *   la palabra, el ícono chico.
 */
export function LogoGlyph({ size = 28, color = "#fff" }: { size?: number; color?: string }) {
  // Por debajo de 24 px la palabra entera no se lee: va la «o» sola con su cinta.
  const chica = size < 24;
  const mascara = `url(${chica ? "/logo-o.svg" : "/logo-oido.svg"})`;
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

/** La silueta del logotipo (720 × 290,25). */
const FIRMA = "url(/logo-oido.svg) center / contain no-repeat";

export default function Logo({
  size = 28,
  withWordmark = true,
}: {
  size?: number;
  withWordmark?: boolean;
}) {
  if (!withWordmark) return <LogoMark size={size} />;
  // El pin y el palo de la «d» sobresalen de las letras: se dibuja a 1,15
  // veces `size` para que la palabra se lea, y los márgenes negativos dejan su
  // caja en `size`, así la barra no cambia de alto.
  const alto = Math.round(size * 1.15);
  const sobra = (alto - size) / 2;
  return (
    <span
      role="img"
      aria-label="Oído"
      className="marca-firma inline-block flex-none align-middle"
      style={{
        height: alto,
        aspectRatio: "720 / 290.25",
        marginBlock: -sobra,
        backgroundColor: "currentColor",
        mask: FIRMA,
        WebkitMask: FIRMA,
      }}
    />
  );
}
