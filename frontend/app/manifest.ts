import type { MetadataRoute } from "next";
import { ICONO_V } from "@/lib/site";

// Web App Manifest de la PWA. Next.js lo sirve en /manifest.webmanifest
// y agrega automáticamente el <link rel="manifest"> en el <head>.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Oído",
    short_name: "Oído",
    description:
      "Quien busca turnos en gastronomía encuentra uno cerca, y el comercio que publica un turno recibe en minutos candidatos por cercanía y reputación.",
    start_url: "/",
    display: "standalone",
    // `background_color` es el fondo de la pantalla de arranque que arma
    // Android al abrir la app instalada, antes de que cargue la nuestra. Va
    // en el color del fondo del ícono: Android muestra ahí el ícono
    // con margen (`icon-maskable-512.png`), que es un cuadrado de ese color, y
    // sobre blanco quedaba un cuadradito suelto con «Oído» en letra de
    // sistema (Julieta: "se ve eso que es feo antes de leerse oído"). Con el
    // mismo color el cuadrado desaparece: se ve el ícono sobre un fondo
    // entero. Si se cambia el fondo del ícono
    // (`scripts/build-icono-app.py`), cambiar esto también. Desde la tarde
    // del 2026-12-13 es el tomate del ícono («oído» a mano en blanco); esa
    // mañana fue el azul tinta del mismo isotipo en crema; del 2026-11-29 a
    // esa fecha, el celeste liso del cielo (`logo-maskable.svg`); antes, el
    // azul hondo del pinche.
    //
    // Ojo: Android usa este color también para su barra de abajo mientras la
    // app está abierta (el 2026-10-19 era crema por eso, y se pasó a blanco).
    // `theme_color` (la barra de arriba) es el negro de arriba de cada
    // pantalla desde el 2026-12-14 (ADR-0039); antes, blanco.
    background_color: "#b8321c",
    theme_color: "#0a0a0a",
    lang: "es",
    icons: [
      {
        src: `/icon-192.png${ICONO_V}`,
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: `/icon-512.png${ICONO_V}`,
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: `/icon-maskable-512.png${ICONO_V}`,
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
