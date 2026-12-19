"use client";

import { useRequireAuth } from "@/lib/use-require-auth";
import { useAuth } from "@/lib/auth-context";
import AppearanceControl from "@/components/AppearanceControl";
import PushToggle from "@/components/PushToggle";
import SesionesAbiertas from "@/components/profile/SesionesAbiertas";
import TusDatos from "@/components/profile/TusDatos";
import { FilaSuave, FilasSuaves, SubpaginaSuave } from "@/components/profile/ProfileParts";
import { Skeleton } from "@/components/ui";
import { GUEST_EMPLOYER_EMAIL, GUEST_WORKER_EMAIL } from "@/lib/worker-profile";

/**
 * Ajustes de la app, juntos y fuera del perfil (sobrecarga visual,
 * 2026-09-30): el perfil dice cómo te ven; esto es cómo usás la app.
 */
export default function SettingsPage() {
  const { user, loading } = useRequireAuth();
  const { logout, impersonating } = useAuth();

  // Nada de esto se pinta en el servidor: `AppearanceControl` y `PushToggle`
  // leen el tema y el permiso del navegador, y pintarlos antes de tener la
  // sesión rompía la hidratación (React #418) y con ella el `data-theme`.
  // Mismo criterio que `/profile`, que espera a la sesión con un skeleton.
  if (loading || !user) {
    return (
      <SubpaginaSuave formulario tarjetas title="">
        <div aria-hidden>
          <Skeleton className="h-20 w-full" />
          <Skeleton className="mt-8 h-44 w-full" />
        </div>
      </SubpaginaSuave>
    );
  }

  // La dirección suave (ADR-0028, 2026-11-20): el cielo corto con la vuelta y
  // el título; en la hoja, la apariencia y la cuenta como filas suaves, sin
  // íconos de colores. ADR-0033 (2026-12-08, maqueta `compu-tarjetas/ajustes.html`):
  // desde `lg`, el lienzo con dos tarjetas, «Apariencia» (5 columnas) y «Cuenta» (7),
  // y debajo «Tus datos» a todo el ancho.
  return (
    <SubpaginaSuave formulario tarjetas title="Ajustes">
      <div className="lg:grid lg:grid-cols-12 lg:gap-5">
        <section className="ajustes-apariencia-compu tarjeta-compu flex flex-col lg:col-span-5">
          <h2 className="titulo-seccion tarjeta-compu-titulo">Apariencia</h2>
          <div className="mt-3 flex flex-1 flex-col">
            <AppearanceControl />
          </div>
        </section>

        <section className="ajustes-cuenta-compu tarjeta-compu mt-8 lg:col-span-7 lg:mt-0">
          <h2 className="titulo-seccion tarjeta-compu-titulo">Cuenta</h2>
          <div className="mt-3">
            <FilasSuaves enTarjeta>
              <PushToggle />
              {/* `/support` es "mis tickets" (GET /support/tickets/mine): para
                  un admin es casi siempre una lista vacía, porque los tickets
                  que importan son los que abren OTROS usuarios. Al admin lo
                  manda al inbox real (/admin/support). */}
              <FilaSuave href={user.role === "admin" ? "/admin/support" : "/support"}>Soporte</FilaSuave>
              {/* Verificación en dos pasos, obligatoria para admin (ADR-0023). */}
              {user.role === "admin" && <FilaSuave href="/admin/seguridad">Verificación en dos pasos</FilaSuave>}
              <FilaSuave onClick={logout}>Cerrar sesión</FilaSuave>
            </FilasSuaves>
          </div>
        </section>

        {/* «Sesiones abiertas» (2026-12-19): en qué dispositivos está abierta
            la cuenta y «Cerrar las demás». No se muestra donde el servidor
            la niega: las cuentas invitadas (una para todos los que entran
            con el PIN) y mirando una cuenta ajena con «Ver como». */}
        {!impersonating && user.email !== GUEST_WORKER_EMAIL && user.email !== GUEST_EMPLOYER_EMAIL && (
          <section className="ajustes-sesiones-compu tarjeta-compu mt-8 lg:col-span-12 lg:mt-0">
            <h2 className="titulo-seccion tarjeta-compu-titulo">Sesiones abiertas</h2>
            <SesionesAbiertas />
          </section>
        )}

        {/* «Tus datos» (2026-12-19): descargar una copia y eliminar la cuenta.
            Una tercera tarjeta a todo el ancho, debajo de las dos de siempre. */}
        <section className="ajustes-datos-compu tarjeta-compu mt-8 lg:col-span-12 lg:mt-0">
          <h2 className="titulo-seccion tarjeta-compu-titulo">Tus datos</h2>
          <TusDatos />
        </section>
      </div>
    </SubpaginaSuave>
  );
}
