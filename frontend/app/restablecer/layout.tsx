import type { Metadata } from "next";
import type { ReactNode } from "react";

// La página es de cliente y no puede exportar `metadata`: va acá. Se llega con
// un enlace de un solo uso que viene por mail y no responde ninguna búsqueda.
// `robots.txt` ya pide no recorrerla, así que un buscador que lo respeta no
// llega a leer este `noindex`: vale para el que la baja igual, y queda puesto
// por si algún día se saca de `robots.txt`. No evita que un buscador liste la
// dirección pelada si otro sitio la enlaza; para eso habría que dejar que la
// recorra, y un robot sobre un enlace con clave podría gastarlo.
export const metadata: Metadata = {
  title: "Elegir una contraseña nueva",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
