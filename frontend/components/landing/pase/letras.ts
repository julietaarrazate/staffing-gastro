import { Archivo, Covered_By_Your_Grace, JetBrains_Mono } from "next/font/google";

/**
 * Las letras de la landing «Pase» (ADR-0037). Las tres son libres (OFL) y
 * sólo se cargan acá: la landing azul tiene las suyas en `../letras.ts`.
 *
 * - Tiza (Covered By Your Grace): el título del inicio, el de quien trabaja
 *   y el del cierre, en mayúsculas escritas a mano. Es la letra de lo
 *   primero que se lee, por eso se precarga.
 * - Texto (Archivo, de Omnibus-Type, Buenos Aires): todo lo demás. Los títulos
 *   de las secciones van en 500 (`.pase-titulo`); 800 y 900 son del papel de
 *   la comanda y de las pantallas de acceso.
 * - Comanda (JetBrains Mono): el papel de la comandera, los rótulos
 *   «Ejemplo» y el pago de cada turno. No se precarga.
 */
const tiza = Covered_By_Your_Grace({
  variable: "--font-pase-tiza",
  subsets: ["latin"],
  weight: "400",
  display: "swap",
});

const texto = Archivo({
  variable: "--font-pase-texto",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800", "900"],
  display: "swap",
});

const comanda = JetBrains_Mono({
  variable: "--font-pase-comanda",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  display: "swap",
  preload: false,
});

/** Las variables de letra, para el contenedor de la landing. */
export const LETRAS_PASE = `${tiza.variable} ${texto.variable} ${comanda.variable}`;
