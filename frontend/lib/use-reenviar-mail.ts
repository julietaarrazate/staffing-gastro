"use client";

import { useState } from "react";
import { api, isRateLimited } from "@/lib/api";

/**
 * Pedir de nuevo el mail para confirmar el email, con el único endpoint de
 * reenvío que hay (`POST /auth/resend-verification`, que no revela si la
 * cuenta existe). Lo comparten el aviso de la bienvenida (`AvisoMail`) y el de
 * adentro de la app (`EmailSinConfirmar`).
 *
 * Anti-enumeración: sólo el límite de intentos se distingue; cualquier otro
 * resultado se trata como un pedido hecho, igual que en `/verificar-email`.
 */
export function useReenviarMail(email: string) {
  const [enviando, setEnviando] = useState(false);
  const [pedido, setPedido] = useState(false);
  const [limitado, setLimitado] = useState(false);

  async function reenviar() {
    setEnviando(true);
    setLimitado(false);
    try {
      await api.post("/auth/resend-verification", { email });
      setPedido(true);
    } catch (err) {
      if (isRateLimited(err)) setLimitado(true);
      else setPedido(true);
    } finally {
      setEnviando(false);
    }
  }

  return { enviando, pedido, limitado, reenviar };
}
