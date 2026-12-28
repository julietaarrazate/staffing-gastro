"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { getErrorMessage } from "@/lib/errors";

/**
 * Corregir la dirección de una cuenta que todavía no la confirmó (auditoría
 * antes de la beta, X1): `POST /auth/me/email`, con la contraseña. El
 * servidor cambia la dirección, deja sin efecto el enlace que salió a la
 * anterior y manda la confirmación a la nueva. Sólo anda mientras la cuenta
 * está sin confirmar.
 *
 * `mailSalio` en falso: la dirección quedó cambiada pero el mail no pudo
 * salir (cupo del día, proveedor caído). No se dice «salió»: se dice que lo
 * pida de nuevo.
 */
export const CORRECCION_FALLO = "No pudimos cambiar la dirección. Probá de nuevo en un rato.";
export const CORRECCION_SALIO = "Listo. Salió a la dirección nueva.";
export const CORRECCION_SIN_MAIL =
  "Guardamos la dirección nueva, pero el mail no pudo salir. Pedilo de nuevo en un rato.";

export type Correccion = { email: string; mailSalio: boolean };

type Respuesta = { email?: string; mail_sent?: boolean } | null | undefined;

export function useCorregirEmail() {
  const { token, refreshUser } = useAuth();
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function corregir(email: string, password: string): Promise<Correccion | null> {
    if (!token) return null;
    setGuardando(true);
    setError(null);
    try {
      const respuesta = await api.post<Respuesta>("/auth/me/email", { email, password }, token);
      try {
        // La banda, la bienvenida y el menú muestran la dirección de la cuenta.
        await refreshUser();
      } catch {
        // La dirección ya quedó cambiada; la cuenta se relee sola al volver a la pestaña.
      }
      return { email: respuesta?.email ?? email, mailSalio: respuesta?.mail_sent !== false };
    } catch (err) {
      setError(getErrorMessage(err, CORRECCION_FALLO));
      return null;
    } finally {
      setGuardando(false);
    }
  }

  return { guardando, error, corregir, limpiarError: () => setError(null) };
}
