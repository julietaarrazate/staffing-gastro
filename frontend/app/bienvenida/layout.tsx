import type { Metadata } from "next";
import type { ReactNode } from "react";

// La página es de cliente y no puede exportar `metadata`: el título de la
// pestaña va acá (antes todas las pantallas con sesión compartían el mismo).
export const metadata: Metadata = { title: "Te damos la bienvenida" };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
