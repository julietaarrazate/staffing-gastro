"use client";

import { useState } from "react";
import Link from "next/link";
import { api, ApiError, isRateLimited, RATE_LIMITED_MESSAGE } from "@/lib/api";
import { Button, TextField } from "@/components/ui";
import PantallaAcceso from "@/components/acceso/pase/PantallaAccesoPase";
import TurnstileWidget, { TurnstileTemprano } from "@/components/TurnstileWidget";
import { TURNSTILE_SITE_KEY } from "@/lib/turnstile";

// Mensaje anti-enumeración: siempre el mismo, exista o no el email (no
// revela si hay o no una cuenta con ese mail). El backend responde 202
// siempre por el mismo motivo (`POST /auth/forgot-password`).
const GENERIC_MESSAGE = "Si el mail existe, te enviamos un enlace para restablecer tu contraseña.";
// El control de seguridad no pasó: el pedido no llegó a mirar el mail, así que
// no dice nada de la cuenta, y decir «te enviamos» dejaría a la persona
// esperando un mail que no salió.
const ROBOT_MESSAGE = "No pudimos comprobar que no seas un robot. Esperá a que termine el control de seguridad y probá de nuevo.";

export default function RecuperarPage() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [limited, setLimited] = useState(false);
  const [robot, setRobot] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setLimited(false);
    setRobot(false);
    let sentOk = true;
    try {
      await api.post("/auth/forgot-password", { email });
    } catch (err) {
      // El límite de intentos es por conexión y no dice nada del mail: se
      // avisa y el formulario queda para reintentar. Lo mismo el control de
      // seguridad (400). Cualquier otro error, aunque falle la red, muestra
      // el mismo mensaje genérico para no revelar nada sobre la cuenta.
      if (isRateLimited(err)) {
        sentOk = false;
        setLimited(true);
      } else if (err instanceof ApiError && err.status === 400) {
        sentOk = false;
        setRobot(true);
      }
      // Cada token de Turnstile sirve una vez: tras un error, uno nuevo.
      setTurnstileReset((n) => n + 1);
    } finally {
      setSubmitting(false);
      if (sentOk) setSent(true);
    }
  }

  return (
    <PantallaAcceso titulo="Recuperar contraseña" bajada="Te mandamos un enlace a tu email para elegir una nueva.">
      {sent ? (
        <p className="rounded-2xl bg-success-tint px-4 py-3 text-center text-sm font-medium text-success-text">
          {GENERIC_MESSAGE}
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <TextField
            type="email"
            name="email"
            autoComplete="email"
            label="Email"
            required
            placeholder="tu@email.com"
            value={email}
            onChange={setEmail}
          />
          <TurnstileWidget resetKey={turnstileReset} onTokenChange={setTurnstileToken} />
          {(limited || robot) && (
            <p role="alert" className="text-sm text-danger-text">
              {limited ? RATE_LIMITED_MESSAGE : ROBOT_MESSAGE}
            </p>
          )}
          <Button
            type="submit"
            fullWidth
            loading={submitting}
            textoCargando="Enviando…"
            disabled={Boolean(TURNSTILE_SITE_KEY) && !turnstileToken}
            motivoApagado={
              Boolean(TURNSTILE_SITE_KEY) && !turnstileToken
                ? "Esperá a que termine el control de seguridad, arriba."
                : null
            }
          >
            Enviar enlace
          </Button>
        </form>
      )}
      <TurnstileTemprano />

      <p className="mt-5 text-center text-sm text-ink-soft">
        <Link href="/login" className="inline-flex min-h-11 items-center font-semibold text-primary-text">
          Volver a ingresar
        </Link>
      </p>
    </PantallaAcceso>
  );
}
