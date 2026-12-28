"use client";

import { useState } from "react";
import { api, isRateLimited } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatShiftStartPhrase, formatShiftTime } from "@/lib/datetime";

/**
 * Pedir de nuevo el mail para confirmar el email desde adentro de la app: el
 * aviso de la bienvenida (`AvisoMail`) y la banda (`EmailSinConfirmar`). Va
 * con la sesión (`POST /auth/me/resend-verification`): el servidor lo manda a
 * la dirección de la cuenta que entró y a ninguna otra, por eso acá no hace
 * falta el control de robot que sí pide el formulario sin sesión de
 * `/verificar-email`.
 *
 * «Lo pedimos» sale sólo si hay un mail saliendo. Con sesión no hay nada que
 * disimular (el formulario sin sesión sí contesta siempre igual, para no
 * revelar si la cuenta existe), así que el servidor dice qué pasó (`outcome`)
 * y acá se repite tal cual: si ya salió uno hace poco o se llegó al tope del
 * día, se dice desde cuándo se puede pedir otro (`aviso`) y el botón queda;
 * si el pedido falla, se dice y se deja volver a probar. Un servidor que
 * todavía no manda `outcome` (una versión anterior) se toma como antes.
 */
export const REENVIO_FALLO = "No pudimos pedir el mail. Probá de nuevo en un rato.";

type Respuesta = { outcome?: string; retry_at?: string | null } | null | undefined;

/** Qué decir cuando el pedido se aceptó pero no salió ningún mail. `null` si
 *  salió (o si el servidor no lo dice). */
export function avisoDelReenvio(respuesta: Respuesta, now: Date = new Date()): string | null {
  const cuando = respuesta?.retry_at;
  switch (respuesta?.outcome) {
    case "too_soon":
      return `Ya te mandamos uno hace unos minutos. Revisá tu correo y el spam; podés pedir otro ${
        cuando ? `a las ${formatShiftTime(cuando)}` : "en unos minutos"
      }.`;
    case "daily_cap":
      return `Ya pediste varios mails hoy. Buscá el último en tu correo y en el spam. Podés pedir otro ${
        cuando ? formatShiftStartPhrase(cuando, now) : "mañana"
      }.`;
    case "already_verified":
      return "Tu email ya está confirmado.";
    default:
      return null;
  }
}

export function useReenviarMail() {
  const { token, refreshUser } = useAuth();
  const [enviando, setEnviando] = useState(false);
  const [pedido, setPedido] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [limitado, setLimitado] = useState(false);
  const [fallo, setFallo] = useState(false);

  async function reenviar() {
    if (!token) return;
    setEnviando(true);
    setLimitado(false);
    setFallo(false);
    setAviso(null);
    try {
      const respuesta = await api.post<Respuesta>("/auth/me/resend-verification", undefined, token);
      const queDecir = avisoDelReenvio(respuesta);
      if (queDecir) setAviso(queDecir);
      else if (respuesta?.outcome === "unavailable") setFallo(true);
      else setPedido(true);
      // Ya estaba confirmado (lo confirmó en otra pestaña o en otro
      // dispositivo): se relee la cuenta y la banda se va sola.
      if (respuesta?.outcome === "already_verified") {
        try {
          await refreshUser();
        } catch {
          // El aviso ya está dicho; la cuenta se relee sola al volver a la pestaña.
        }
      }
    } catch (err) {
      if (isRateLimited(err)) setLimitado(true);
      else setFallo(true);
    } finally {
      setEnviando(false);
    }
  }

  return { enviando, pedido, aviso, limitado, fallo, reenviar };
}
