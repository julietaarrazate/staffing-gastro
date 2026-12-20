"use client";

// Toggle de notificaciones push en /profile (ver docs/reference/ACCESO_MODERNO.md).
// Mismo look & feel que las filas de acción de esa pantalla (icono + texto +
// estado), como componente aparte porque ese `Row` es privado del archivo.

import { useEffect, useId, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { leerCapacidad, sePuedeUsar, useCapacidad } from "@/lib/capacidades";
import ComoHabilitarlo from "@/components/ComoHabilitarlo";
import {
  getCurrentPushSubscription,
  subscribeToPush,
  unsubscribeFromPush,
} from "@/lib/push";
import { Spinner, useToast } from "@/components/ui";

const FALLA_ACTIVAR =
  "No pudimos activar las notificaciones. Probá de nuevo en un rato.";
const FALLA_DESACTIVAR =
  "No pudimos desactivar las notificaciones. Probá de nuevo en un rato.";

// Una fila suave de «Ajustes» (ADR-0028, 2026-11-20), como `FilaSuave` de
// `profile/ProfileParts`: sin ícono de color, el nombre y el estado al final.
const FILA =
  "flex min-h-[54px] w-full items-center justify-between gap-3 py-2.5 pl-4 pr-3.5 text-left";

export default function PushToggle() {
  const { token, impersonating } = useAuth();
  const hintId = useId();
  const toast = useToast();
  const capacidad = useCapacidad("avisos");
  const { estado, releer, listo } = capacidad;
  const [enabled, setEnabled] = useState(false);
  // Hasta leer el navegador no se sabe si hay algo que chequear.
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(false);
  const puede = sePuedeUsar(estado);

  useEffect(() => {
    if (!listo) return;
    if (!puede) {
      setChecking(false);
      return;
    }
    getCurrentPushSubscription()
      .then((sub) => setEnabled(!!sub))
      .finally(() => setChecking(false));
  }, [listo, puede]);

  // Las notificaciones de este dispositivo son de la cuenta que tiene la
  // sesión abierta acá. En «Ver como» el `token` es el de la persona que la
  // admin está viendo, pero el dispositivo es de la admin: prenderlas lo
  // dejaba a nombre de esa persona, y apagarlas le cancelaba las suyas. Queda
  // deshabilitado y lo dice.
  const locked = impersonating !== null;

  async function toggle() {
    if (!token || loading || locked) return;
    setLoading(true);
    try {
      if (enabled) {
        await unsubscribeFromPush(token);
        setEnabled(false);
      } else {
        const ok = await subscribeToPush(token);
        setEnabled(ok);
        releer();
        // Si la persona rechazó el permiso, la fila pasa a explicar cómo
        // activarlo; con cualquier otra falla, el aviso flotante.
        if (!ok && leerCapacidad("avisos") !== "denegado")
          toast(FALLA_ACTIVAR, "error");
      }
    } catch {
      // Rechazar el permiso en el diálogo hace que `subscribe` rechace
      // (NotAllowedError): ahí la fila pasa a «Bloqueadas» y no va el aviso.
      const bloqueado = leerCapacidad("avisos") === "denegado";
      releer();
      if (!bloqueado)
        toast(enabled ? FALLA_DESACTIVAR : FALLA_ACTIVAR, "error");
    } finally {
      setLoading(false);
    }
  }

  // Antes de leer el navegador (o sin nada que la persona pueda hacer): no se muestra.
  if (!listo) return null;
  if (estado === "sin_soporte" && capacidad.plataforma !== "iphone") return null;

  // Sin poder activar desde acá (bloqueadas, iPhone sin la app, sin internet,
  // sin soporte en un iPhone viejo): la fila no es un botón; dice qué pasa y
  // cómo seguir.
  if (!puede) {
    const chip = {
      denegado: "Bloqueadas",
      instalar: "Sin instalar",
      sin_conexion: "Sin conexión",
      sin_soporte: "No disponible",
    }[estado as "denegado" | "instalar" | "sin_conexion" | "sin_soporte"];
    return (
      <div>
        <div className={FILA + " pb-1.5"}>
          <span className="flex-1 text-fila font-semibold text-ink">
            Avisos en el teléfono
          </span>
          <span className="chip-suave !py-0.5 !text-xs text-ink-soft">{chip}</span>
        </div>
        <ComoHabilitarlo
          capacidad="avisos"
          lectura={capacidad}
          className="pb-3.5 pl-4 pr-4 text-caption text-ink-soft"
          testId="avisos-como-habilitarlo"
        />
      </div>
    );
  }

  const row = (
    <button
      type="button"
      onClick={toggle}
      disabled={checking || loading || locked}
      aria-describedby={locked ? hintId : undefined}
      className={FILA + " disabled:opacity-70"}
    >
      <span className="flex-1 text-fila font-semibold text-ink">
        Avisos en el teléfono
      </span>
      {checking || loading ? (
        <Spinner size={16} className="text-ink-mute" />
      ) : (
        <span
          className={
            "rounded-full px-2.5 py-0.5 text-xs font-semibold " +
            (enabled
              ? "bg-success-tint text-success-text"
              : "chip-suave !py-0.5 text-ink-soft")
          }
        >
          {enabled ? "Activadas" : "Desactivadas"}
        </span>
      )}
    </button>
  );

  if (!locked) return row;

  // La explicación va fuera del botón para que no se atenúe con él, alineada
  // con el texto de la fila (16 de margen + 36 del ícono + 12 de separación).
  return (
    <div>
      {row}
      <p
        id={hintId}
        className="-mt-1.5 pb-3.5 pl-4 pr-4 text-caption text-ink-soft"
      >
        Mientras ves la app como otra persona no se pueden cambiar las
        notificaciones de este dispositivo.
      </p>
    </div>
  );
}
