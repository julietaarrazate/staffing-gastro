"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { api, ApiError } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { loginHref } from "@/lib/safe-next";
import { useEsperaServidorOcupado } from "@/lib/use-espera-servidor-ocupado";
import { Button, TextField } from "@/components/ui";
import PantallaAcceso from "@/components/acceso/pase/PantallaAccesoPase";

function RestablecerForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // El token se guarda en estado y se saca de la barra de direcciones: así no
  // queda en el historial ni en una captura, y tampoco se guarda en el
  // navegador (en un equipo compartido, reabrir la pestaña lo devolvería). Si
  // la página se recarga se pierde, pero el enlace del mail sigue sirviendo:
  // por eso el aviso de «sin enlace» manda a tocarlo de nuevo antes que a
  // pedir otro (un pedido dentro de los 5 minutos no manda nada).
  const [token] = useState(() => searchParams.get("token"));
  useEffect(() => {
    if (new URL(window.location.href).searchParams.has("token")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // El servidor dijo que este enlace venció o ya se usó: escribir la clave
  // otra vez no sirve, lo que sigue es pedir otro.
  const [vencido, setVencido] = useState(false);
  // 503 `server_busy`: el botón espera los segundos que pidió el servidor.
  const { esperando: servidorOcupado, esperar } = useEsperaServidorOcupado();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (servidorOcupado) return;
    setError(null);

    if (!token) return;
    // Validación propia: el aviso del navegador (`minLength`) sale en su idioma
    // y no en español rioplatense.
    if (password.length < 8) {
      setError("La contraseña tiene que tener al menos 8 caracteres.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Las contraseñas no coinciden.");
      return;
    }

    setSubmitting(true);
    try {
      await api.post("/auth/reset-password", { token, new_password: password });
      router.push(loginHref({ aviso: "clave-actualizada" }));
    } catch (err) {
      // El único 400 de esta ruta es «enlace inválido o vencido» (una clave
      // que no pasa la validación da 422). Incluye el enlace copiado a mano
      // que llegó cortado: por eso el aviso no afirma que venció.
      if (err instanceof ApiError && err.status === 400) {
        setVencido(true);
        return;
      }
      esperar(err);
      setError(getErrorMessage(err, "No se pudo restablecer la contraseña"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PantallaAcceso
      titulo={!token ? "Falta el enlace" : vencido ? "Ese enlace ya no sirve" : "Elegí una nueva contraseña"}
      bajada={token && !vencido ? "Escribila dos veces para confirmar." : undefined}
    >
      {!token ? (
        <p data-testid="restablecer-sin-enlace" className="text-sm text-ink">
          Volvé a tocar el que te mandamos por mail: sirve durante una hora. Si no lo encontrás o ya pasó ese tiempo,{" "}
          <Link href="/recuperar" className="font-semibold text-primary-text underline underline-offset-2">
            pedí otro
          </Link>
          .
        </p>
      ) : vencido ? (
        <div>
          <p role="alert" className="text-sm text-ink">
            Venció, ya se usó o llegó incompleto. Pedí otro y te mandamos uno nuevo. Si lo habías copiado a mano, probá
            antes tocándolo desde el mail.
          </p>
          <Link href="/recuperar" className="mt-4 block">
            <Button type="button" fullWidth>
              Pedir otro enlace
            </Button>
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <TextField
            type="password"
            name="new-password"
            autoComplete="new-password"
            label="Nueva contraseña"
            required
            placeholder="Mín. 8 caracteres"
            value={password}
            onChange={setPassword}
          />
          <TextField
            type="password"
            name="confirm-password"
            autoComplete="new-password"
            label="Confirmá la nueva contraseña"
            required
            placeholder="Repetí la contraseña"
            value={confirmPassword}
            onChange={setConfirmPassword}
          />
          {error && (
            <p role="alert" className="text-sm text-danger-text">
              {error}
            </p>
          )}
          <Button
            type="submit"
            fullWidth
            loading={submitting}
            textoCargando="Guardando…"
            disabled={servidorOcupado}
            motivoApagado={servidorOcupado ? "Hay mucha gente entrando a la vez. Se habilita solo en unos segundos." : null}
          >
            Restablecer contraseña
          </Button>
        </form>
      )}

      <p className="mt-5 text-center text-sm text-ink-soft">
        <Link href="/login" className="inline-flex min-h-11 items-center font-semibold text-primary-text">
          Volver a ingresar
        </Link>
      </p>
    </PantallaAcceso>
  );
}

export default function RestablecerPage() {
  return (
    <Suspense>
      <RestablecerForm />
    </Suspense>
  );
}
