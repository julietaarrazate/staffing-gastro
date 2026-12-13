"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { haySesionGuardada, useAuth } from "@/lib/auth-context";
import { homeDelRol } from "@/lib/home-del-rol";
import LandingCorta from "@/components/landing/LandingCorta";

// La puerta de "/": la landing para visitantes, la home del rol para quien ya
// entró. Es cliente porque depende de la sesión; la página (app/page.tsx)
// queda de servidor para poder llevar metadata y datos estructurados.

// Home de cada rol: a dónde mandamos a un usuario ya logueado. La landing es
// marketing (para visitantes sin sesión); quien ya entró va directo a su app.

export default function LandingGate() {
  const { user, loading, reconnecting } = useAuth();
  const router = useRouter();
  // Se lee después de montar: el HTML estático es de visitante (ver abajo) y
  // la primera pintura del cliente tiene que coincidir con él.
  const [conSesionGuardada, setConSesionGuardada] = useState(false);
  useEffect(() => {
    setConSesionGuardada(haySesionGuardada());
  }, []);

  // Si ya hay sesión, no mostramos la landing de marketing: redirigimos a la
  // home del rol. La landing queda sólo para visitantes sin cuenta.
  useEffect(() => {
    if (!loading && user) {
      router.replace(homeDelRol(user.role));
    }
  }, [loading, user, router]);

  // Abierta desde el ícono instalado y sin sesión también se ve la landing
  // (Julieta, 2026-10-13). Del 12 al 13 de octubre mandaba directo a
  // "/login", pero quien instala antes de registrarse, o sale de su cuenta,
  // se quedaba sin poder leer qué es Oído: en Android, con la app instalada,
  // Chrome abre el link adentro de la app y no hay otra forma de llegar.
  // "Ingresar" y "Crear cuenta" están arriba, en el encabezado.

  // Sólo ocultamos la landing cuando YA sabemos que hay sesión (redirigiendo a
  // la home del rol). Antes se ocultaba también mientras `loading` — pero como
  // esta ruta se prerenderiza estática y en el prerender `loading` arranca en
  // `true`, el HTML estático salía VACÍO: el visitante veía blanco hasta que el
  // cliente hidrataba y verificaba sesión. Al no bloquear por `loading`, el
  // contenido de marketing queda en el HTML estático y pinta al instante; el
  // usuario logueado igual se va por el `useEffect` de arriba (un parpadeo
  // breve del landing es preferible a un blanco para todos los visitantes).
  if (user) return null;

  // Hay una sesión guardada y todavía se está verificando, o el servidor no
  // contesta (U114): no es un visitante, así que no va la landing con
  // «Ingresar». Estado neutro hasta que `AuthProvider` sepa quién es
  // (reintenta solo). Hasta el 2026-12-13 la verificación la tapaba la
  // pantalla de bienvenida, que se sacó.
  if (reconnecting || (loading && conSesionGuardada)) {
    return (
      <main className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center">
        <p role="status" className="font-display text-h2 font-semibold tracking-tight text-ink">
          Abriendo tu cuenta…
        </p>
        <p className="mt-2 max-w-xs text-sm text-ink/60">Puede tardar unos segundos.</p>
      </main>
    );
  }

  return <LandingCorta />;
}
