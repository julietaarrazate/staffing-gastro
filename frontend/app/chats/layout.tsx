import type { Metadata } from "next";
import type { ReactNode } from "react";
import MarcoChats from "./MarcoChats";

// El marco es de cliente y no puede exportar `metadata`: el título de la
// pestaña va acá (antes todas las pantallas con sesión compartían el mismo).
export const metadata: Metadata = { title: "Chats" };

export default function Layout({ children }: { children: ReactNode }) {
  return <MarcoChats>{children}</MarcoChats>;
}
