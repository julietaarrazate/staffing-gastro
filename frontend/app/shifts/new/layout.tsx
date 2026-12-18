import type { Metadata } from "next";
import type { ReactNode } from "react";

// La página es de cliente y no puede exportar `metadata`: el título de la
// pestaña va acá. Va entero (`absolute`): el layout de `/shifts` ya fija un
// título, y con eso el molde «… — Oído» del layout raíz no llega hasta acá.
export const metadata: Metadata = { title: { absolute: "Publicar turno — Oído" } };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
