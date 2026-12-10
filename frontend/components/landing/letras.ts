import { Anton } from "next/font/google";
import { brocha, mano } from "@/lib/letras";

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
 * - Mansalva: lo anotado a mano («sugerencia de la casa», la tiza de la
 *   pizarra). De una tipógrafa argentina.
 */
const cartel = Anton({
  variable: "--font-cartel",
  subsets: ["latin"],
  weight: "400",
  display: "swap",
});

/** Las variables de letra, para el contenedor `[data-landing]`. */
export const LETRAS_LANDING = `${cartel.variable} ${brocha.variable} ${mano.variable}`;
