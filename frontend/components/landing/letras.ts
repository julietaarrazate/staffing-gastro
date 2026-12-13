import { Anton, Archivo, Covered_By_Your_Grace } from "next/font/google";
import { brocha } from "@/lib/letras";

/**
 * Las letras de la landing (ver docs/design-system/typography.md). Son
 * libres (OFL). La brocha y la letra a mano se comparten con la app
 * (`lib/letras.ts`). Ninguna va en el layout raíz.
 *
 * - Cartel (Anton, desde el 2026-12-10; antes la brocha Sedgwick Ave
 *   Display): todos los títulos, es decir el inicio, los de sección, el
 *   cierre y los nombres de la carta. Va en mayúsculas. Es la del título
 *   que se ve al abrir, por eso se precarga. La brocha sigue en la app
 *   (`lib/letras.ts`) y se deja en el contenedor por las piezas que la
 *   landing comparte con ella. Hasta el 2026-12-10 los títulos de sección
 *   iban en Abril Fatface (la «letra mixta» del 2026-11-18); ya no se carga.
 * - Tiza (Covered By Your Grace, desde el 2026-12-13; antes Mansalva): la
 *   pizarra de precios, en mayúsculas escritas a mano, como el menú de una
 *   vidriera (Julieta eligió entre cuatro). No se precarga: la pizarra está
 *   lejos del inicio. Mansalva sigue en la app (`lib/letras.ts`).
 * - Texto corrido (Archivo, desde el 2026-12-13, paleta «tinta», ADR-0036):
 *   de Omnibus-Type, una fundidora de Buenos Aires. Reemplaza a Inter en la
 *   landing; la app sigue con Inter.
 */
const cartel = Anton({
  variable: "--font-cartel",
  subsets: ["latin"],
  weight: "400",
  display: "swap",
});

const tiza = Covered_By_Your_Grace({
  variable: "--font-tiza",
  subsets: ["latin"],
  weight: "400",
  display: "swap",
  preload: false,
});

const texto = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

/** Las variables de letra, para el contenedor `[data-landing]`. */
export const LETRAS_LANDING = `${cartel.variable} ${brocha.variable} ${tiza.variable} ${texto.variable}`;
