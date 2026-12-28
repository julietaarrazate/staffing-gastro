"use client";

import { useState, type FormEvent } from "react";
import { Button, Sheet, TextField } from "@/components/ui";
import { useCorregirEmail, type Correccion } from "@/lib/use-corregir-email";

/**
 * La hoja «Corregí tu email»: quien escribió mal su dirección al registrarse
 * la cambia acá, con su contraseña, y el mail de confirmación sale a la nueva
 * (auditoría antes de la beta, X1). Se abre desde la bienvenida
 * (`AvisoMail`), desde la banda de adentro y desde el cartel que frena
 * publicar o postularse (`EmailSinConfirmar`). Sólo existe mientras el email
 * está sin confirmar.
 */
export default function CorregirEmail({
  open,
  onClose,
  emailActual,
  alCorregir,
}: {
  open: boolean;
  onClose: () => void;
  emailActual: string;
  alCorregir: (correccion: Correccion) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Corregí tu email" sigueAlTeclado>
      {/* El formulario se monta al abrir: cada vez arranca con la dirección
          de ahora y sin la contraseña de la vez anterior. */}
      <Formulario emailActual={emailActual} alCorregir={alCorregir} />
    </Sheet>
  );
}

function Formulario({
  emailActual,
  alCorregir,
}: {
  emailActual: string;
  alCorregir: (correccion: Correccion) => void;
}) {
  const { guardando, error, corregir, limpiarError } = useCorregirEmail();
  const [email, setEmail] = useState(emailActual);
  const [password, setPassword] = useState("");
  const [intento, setIntento] = useState(false);

  const limpio = email.trim();
  const errorEmail = !intento
    ? undefined
    : !limpio
      ? "Escribí tu email."
      : limpio.toLowerCase() === emailActual.toLowerCase()
        ? "Es la dirección que ya tenías. Escribí la correcta."
        : undefined;
  const errorClave = intento && !password ? "Escribí tu contraseña." : undefined;

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setIntento(true);
    if (!limpio || limpio.toLowerCase() === emailActual.toLowerCase() || !password) return;
    const correccion = await corregir(limpio, password);
    if (correccion) alCorregir(correccion);
  }

  return (
    <form onSubmit={guardar} noValidate data-testid="corregir-email" className="flex flex-col gap-4 pb-1">
      <p className="text-sm text-ink-soft">Te mandamos el mail para confirmar a la dirección nueva.</p>
      <TextField
        type="email"
        name="email"
        autoComplete="email"
        inputMode="email"
        label="Email"
        value={email}
        onChange={(valor) => {
          setEmail(valor);
          limpiarError();
        }}
        error={errorEmail}
        required
      />
      <div>
        <TextField
          type="password"
          name="current-password"
          autoComplete="current-password"
          label="Tu contraseña"
          value={password}
          onChange={(valor) => {
            setPassword(valor);
            limpiarError();
          }}
          error={errorClave}
          required
        />
        {!errorClave && <p className="mt-1.5 text-xs text-ink-soft">Así sabemos que sos vos.</p>}
      </div>
      {error && (
        <p role="alert" data-testid="corregir-email-error" className="text-sm text-danger-text">
          {error}
        </p>
      )}
      <Button type="submit" fullWidth loading={guardando}>
        Guardar y mandar el mail
      </Button>
    </form>
  );
}
