"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/cn";
import { loginHref, nextDeCabecera, registerHref, safeNext } from "@/lib/safe-next";
import Isotipo from "@/components/landing/pase/Isotipo";

/**
 * La barra de arriba de las pantallas de acceso en la compu (ADR-0038): negra,
 * con el «oído» en blanco, como el encabezado de la landing. La pantalla en la
 * que estás queda subrayada en tomate y la otra en contorno: el único relleno
 * tomate de la pantalla es su botón principal. En el celular y la tablet no
 * se dibuja (el «oído» va arriba de la pantalla).
 */
export default function BarraAccesoPase() {
  const { user, loading, reconnecting } = useAuth();
  return (
    <header className="barra-pase safe-top sticky top-0 z-40 bg-pase-fondo text-white print:hidden">
      <div className="app-ancho flex h-[3.8125rem] items-center justify-between">
        <Link href="/" aria-label="Inicio" className="rounded-lg">
          <Isotipo color="#ffffff" className="w-[4.375rem]" />
        </Link>
        <nav aria-label="Principal" className="flex items-center gap-2 text-sm font-semibold">
          {/* Hay una sesión guardada y el servidor todavía no contestó: ni
              «Ingresar», que haría creer que la sesión se perdió. */}
          {!loading && !user && reconnecting && (
            <span role="status" className="whitespace-nowrap text-white/80">
              Reconectando…
            </span>
          )}
          {!loading && !user && !reconnecting && (
            <Suspense fallback={<Enlaces next={null} />}>
              <EnlacesConVuelta />
            </Suspense>
          )}
        </nav>
      </div>
    </header>
  );
}

/** Entre `/login` y `/register` se pasa el `next` que ya traían (validado). */
function EnlacesConVuelta() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const next =
    pathname === "/login" || pathname === "/register"
      ? safeNext(searchParams.get("next"))
      : nextDeCabecera(pathname, searchParams.toString());
  return <Enlaces next={next} />;
}

function Enlaces({ next }: { next: string | null }) {
  const pathname = usePathname();
  return (
    <>
      <Enlace href={loginHref({ next })} aca={pathname === "/login"}>
        Ingresar
      </Enlace>
      <Enlace href={registerHref({ next })} aca={pathname === "/register"} contorno>
        Crear cuenta
      </Enlace>
    </>
  );
}

function Enlace({ href, aca, contorno, children }: { href: string; aca: boolean; contorno?: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={aca ? "page" : undefined}
      className={cn(
        "inline-flex h-10 items-center whitespace-nowrap rounded-xl px-4 transition duration-150 active:scale-95",
        !aca && "hover:bg-white/10",
        !aca && contorno && "shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.55)]"
      )}
    >
      <span className={cn(aca && "barra-pase-aca")}>{children}</span>
    </Link>
  );
}
