"use client";

// Panel de admin ordenado por secciones (pedido de Julieta, 2026-10-20: "muy
// genérico y poco ordenado"). Antes era una sola página larga con métricas,
// cola de verificación y usuarios mezclados; ahora cada sección responde una
// sola pregunta (la regla de producto del 2026-09-28) y el menú muestra
// cuántos pendientes hay. El control de acceso vive acá, una sola vez.
// En el celular (menos de 768 px) no hay menú de píldoras (Julieta, 2026-12-19):
// la portada trae la grilla de secciones y las pantallas de adentro un «‹ Panel».

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useRequireAuth } from "@/lib/use-require-auth";
import { useAuth } from "@/lib/auth-context";
import { EmptyState, OidoLoader } from "@/components/ui";
import { ShieldIcon } from "@/components/icons";
import { AdminInboxProvider, useAdminInbox } from "@/components/admin/AdminInbox";
import { NAV, isActive } from "@/components/admin/secciones";
import { PantallaAdmin } from "@/components/admin/PantallaAdmin";

function AdminNav({ pathname }: { pathname: string }) {
  const { inbox } = useAdminInbox();
  return (
    <nav aria-label="Secciones del panel" className="admin-menu hidden md:block md:w-52 md:shrink-0 lg:w-60 print:hidden">
      <ul className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:sticky md:top-24 md:mx-0 md:flex-col md:overflow-visible md:px-0">
        {NAV.map((item) => {
          const active = isActive(pathname, item.href);
          const badge = item.badge?.(inbox) ?? null;
          return (
            <li key={item.href} className="shrink-0">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className="admin-nav-item"
              >
                {item.label}
                {badge && (
                  <span className="rounded-full bg-danger-tint px-1.5 text-xs font-bold text-danger-text">
                    {badge}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  const { user, token, loading } = useRequireAuth();
  // Admin sin la verificación en dos pasos (ADR-0023): el backend le
  // responde 403 a todo lo de admin y `AuthProvider` la trae a
  // /admin/seguridad. Mientras tanto, ni menú ni contadores: sólo el alta.
  const { twoFactorSetupPending } = useAuth();
  const pathname = usePathname();

  if (loading) {
    return (
      <div className="flex justify-center px-4 py-16">
        <OidoLoader label="Cargando el panel…" />
      </div>
    );
  }

  if (!user || user.role !== "admin") {
    return (
      <div className="mx-auto max-w-md px-4 py-20">
        <EmptyState
          icon={<ShieldIcon size={26} />}
          title="Acceso restringido"
          queHacer="Esta sección es sólo para administradores. Si tendrías que verla, entrá con tu cuenta de admin."
        />
      </div>
    );
  }

  return (
    <AdminInboxProvider token={twoFactorSetupPending ? null : token} refreshKey={pathname}>
      {/* Mismo árbol con o sin menú: al terminar el alta aparece el menú
          y la pantalla no se remonta (perdería los códigos a la vista). */}
      <PantallaAdmin
        tituloPorDefecto={NAV.find((n) => isActive(pathname, n.href))?.label ?? "Administración"}
        menu={!twoFactorSetupPending && <AdminNav pathname={pathname} />}
      >
        {children}
      </PantallaAdmin>
    </AdminInboxProvider>
  );
}
