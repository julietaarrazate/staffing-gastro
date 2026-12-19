// Las secciones del panel de admin y sus contadores: una sola lista para el
// menú de la tablet y la compu (`app/admin/PanelAdmin.tsx`) y para la grilla de
// accesos de la portada en el celular (`app/admin/page.tsx`).

import { formatCount } from "@/components/admin/AdminInbox";
import type { AdminInbox } from "@/components/admin/AdminInbox";

export type NavItem = {
  href: string;
  label: string;
  badge?: (inbox: AdminInbox) => string | null;
};

export const NAV: NavItem[] = [
  { href: "/admin", label: "Hoy" },
  {
    href: "/admin/en-vivo",
    label: "Turnos en vivo",
    badge: (i) => (i.urgentUncovered ? formatCount(i.urgentUncovered, Infinity) : null),
  },
  { href: "/admin/personas", label: "Personas" },
  {
    href: "/admin/verificacion",
    label: "Verificación",
    badge: (i) => (i.identities ? formatCount(i.identities, Infinity) : null),
  },
  {
    href: "/admin/support",
    label: "Soporte",
    badge: (i) => (i.openTickets ? formatCount(i.openTickets) : null),
  },
  { href: "/admin/leads", label: "Crecimiento" },
  { href: "/admin/metricas", label: "Métricas" },
  { href: "/admin/herramientas", label: "Herramientas" },
  // Uso y cupo de cada servicio externo, y lo que vence (ADR-0030).
  { href: "/admin/servicios", label: "Servicios" },
  // Verificación en dos pasos de la cuenta (ADR-0023).
  { href: "/admin/seguridad", label: "Seguridad" },
  // Qué hizo cada admin, sobre quién y cuándo.
  { href: "/admin/registro", label: "Registro" },
];

export function isActive(pathname: string, href: string): boolean {
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}
