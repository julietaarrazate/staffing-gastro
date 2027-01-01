// Las secciones del panel de admin y sus contadores: una sola lista para el
// menú de la tablet y la compu (`app/admin/PanelAdmin.tsx`) y para la grilla de
// accesos de la portada en el celular (`app/admin/page.tsx`).

import { formatCount } from "@/components/admin/AdminInbox";
import type { AdminInbox } from "@/components/admin/AdminInbox";
import {
  ActivityIcon,
  CalendarIcon,
  ChartIcon,
  IdCardIcon,
  MapPinIcon,
  MessageIcon,
  RegistroIcon,
  ShieldIcon,
  SunIcon,
  TrendingUpIcon,
  UsersIcon,
  WrenchIcon,
} from "@/components/icons";

export type NavItem = {
  href: string;
  label: string;
  /** El de la grilla de «Hoy» en el celular. */
  Icon: typeof SunIcon;
  badge?: (inbox: AdminInbox) => string | null;
};

export const NAV: NavItem[] = [
  { href: "/admin", label: "Hoy", Icon: SunIcon },
  {
    href: "/admin/en-vivo",
    label: "Turnos en vivo",
    Icon: ActivityIcon,
    badge: (i) => (i.urgentUncovered ? formatCount(i.urgentUncovered, Infinity) : null),
  },
  { href: "/admin/personas", label: "Personas", Icon: UsersIcon },
  {
    href: "/admin/verificacion",
    label: "Verificación",
    Icon: IdCardIcon,
    badge: (i) => (i.identities ? formatCount(i.identities, Infinity) : null),
  },
  // Locales de los comercios que esperan validación (ADR-0063).
  {
    href: "/admin/locales",
    label: "Locales",
    Icon: MapPinIcon,
    badge: (i) => (i.pendingLocations ? formatCount(i.pendingLocations, Infinity) : null),
  },
  {
    href: "/admin/support",
    label: "Soporte",
    Icon: MessageIcon,
    badge: (i) => (i.openTickets ? formatCount(i.openTickets) : null),
  },
  { href: "/admin/leads", label: "Crecimiento", Icon: TrendingUpIcon },
  { href: "/admin/metricas", label: "Métricas", Icon: ChartIcon },
  { href: "/admin/herramientas", label: "Herramientas", Icon: WrenchIcon },
  // Uso y cupo de cada servicio externo, y lo que vence (ADR-0030).
  { href: "/admin/servicios", label: "Servicios", Icon: CalendarIcon },
  // Verificación en dos pasos de la cuenta (ADR-0023).
  { href: "/admin/seguridad", label: "Seguridad", Icon: ShieldIcon },
  // Qué hizo cada admin, sobre quién y cuándo.
  { href: "/admin/registro", label: "Registro", Icon: RegistroIcon },
];

export function isActive(pathname: string, href: string): boolean {
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}
