"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { loginHref } from "@/lib/safe-next";
import { useEsperaServidorOcupado } from "@/lib/use-espera-servidor-ocupado";
import { Button, TextField } from "@/components/ui";
import PantallaAcceso from "@/components/acceso/pase/PantallaAccesoPase";

function RestablecerForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // El token se guarda en estado y se saca de la barra de direcciones: así no
  // queda en el historial ni en una captura. Recargar muestra «pedí uno nuevo».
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
  // 503 `server_busy`: el botón espera los segundos que pidió el servidor.
  const { esperando: servidorOcupado, esperar } = useEsperaServidorOcupado();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (servidorOcupado) return;
    setError(null);

    if (!token) {
      setError("El enlace es inválido. Pedí uno nuevo desde 'Olvidaste tu contraseña'.");
      return;
    }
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
      esperar(err);
      setError(getErrorMessage(err, "No se pudo restablecer la contraseña"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PantallaAcceso titulo="Elegí una nueva contraseña" bajada="Escribila dos veces para confirmar.">
      {!token ? (
        <p className="text-sm text-danger-text">
          El enlace no sirve: está incompleto o mal copiado. Pedí uno nuevo desde{" "}
          <Link href="/recuperar" className="font-semibold text-primary-text">
            recuperar contraseña
          </Link>
          .
        </p>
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
