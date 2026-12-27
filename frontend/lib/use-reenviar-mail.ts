"use client";

import { useState } from "react";
import { api, isRateLimited } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

/**
 * Pedir de nuevo el mail para confirmar el email desde adentro de la app: el
 * aviso de la bienvenida (`AvisoMail`) y la banda (`EmailSinConfirmar`). Va
 * con la sesión (`POST /auth/me/resend-verification`): el servidor lo manda a
 * la dirección de la cuenta que entró y a ninguna otra, por eso acá no hace
 * falta el control de robot que sí pide el formulario sin sesión de
 * `/verificar-email`.
 *
 * «Lo pedimos» sale sólo si el servidor aceptó el pedido. Con sesión no hay
 * nada que disimular (el formulario sin sesión sí contesta siempre igual, para
 * no revelar si la cuenta existe): si el pedido falla, se dice y se deja
 * volver a probar.
 */
export const REENVIO_FALLO = "No pudimos pedir el mail. Probá de nuevo en un rato.";

export function useReenviarMail() {
  const { token } = useAuth();
  const [enviando, setEnviando] = useState(false);
  const [pedido, setPedido] = useState(false);
  const [limitado, setLimitado] = useState(false);
  const [fallo, setFallo] = useState(false);

  async function reenviar() {
    if (!token) return;
    setEnviando(true);
    setLimitado(false);
    setFallo(false);
    try {
      await api.post("/auth/me/resend-verification", undefined, token);
      setPedido(true);
    } catch (err) {
      if (isRateLimited(err)) setLimitado(true);
      else setFallo(true);
    } finally {
      setEnviando(false);
    }
  }

  return { enviando, pedido, limitado, fallo, reenviar };
}
