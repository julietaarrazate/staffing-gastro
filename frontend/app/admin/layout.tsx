import type { Metadata } from "next";
import type { ReactNode } from "react";
import PanelAdmin from "./PanelAdmin";

// El marco es de cliente y no puede exportar `metadata`: el título de la
// pestaña va acá (antes todas las pantallas con sesión compartían el mismo).
export const metadata: Metadata = {
  title: "Panel de admin",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return <PanelAdmin>{children}</PanelAdmin>;
}
