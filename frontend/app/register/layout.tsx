import type { Metadata } from "next";
import type { ReactNode } from "react";

// La página es de cliente y no puede exportar `metadata`: va acá. Sin esto
// heredaba el título genérico y ninguna dirección canónica.
export const metadata: Metadata = {
  title: "Crear cuenta",
  description:
    "Creá tu cuenta en Oído: publicá turnos gastronómicos o encontrá turnos cerca tuyo. Abrimos barrio por barrio en la Ciudad de Buenos Aires.",
  alternates: { canonical: "/register" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* La foto de arriba es un fondo de CSS: sin esto el navegador la pide
          recién después de cargar el JavaScript, y es lo más grande que se ve
          al entrar desde el celular (en la compu no se dibuja). */}
      <link
        rel="preload"
        as="image"
        href="/landing/pase/acceso-comandas.webp"
        media="(max-width: 1023px)"
        fetchPriority="high"
      />
      {children}
    </>
  );
}
