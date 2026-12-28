"use client";

import { useState } from "react";
import { RATE_LIMITED_MESSAGE } from "@/lib/api";
import { REENVIO_FALLO, useReenviarMail } from "@/lib/use-reenviar-mail";
import { CORRECCION_SALIO, CORRECCION_SIN_MAIL, type Correccion } from "@/lib/use-corregir-email";
import CorregirEmail from "@/components/CorregirEmail";

/**
 * Aviso de la bienvenida tras el alta con email y contraseña. El alta no sabe
 * si el mail llegó a salir (el envío es aparte y puede fallar sin que la
 * persona lo vea), así que NO afirma que se mandó: dice qué se está haciendo,
 * muestra a qué dirección, y ofrece las dos salidas: pedirlo de nuevo, con la
 * sesión (`lib/use-reenviar-mail.ts`), y corregir la dirección si la escribió
 * mal (`components/CorregirEmail.tsx`).
 */
export default function AvisoMail({ email }: { email: string }) {
  const { enviando, pedido, aviso, confirmado, limitado, fallo, reenviar, limpiar } = useReenviarMail();
  const [corrigiendo, setCorrigiendo] = useState(false);
  const [correccion, setCorreccion] = useState<Correccion | null>(null);
  // La dirección a la que va el mail: la corregida, aunque la cuenta todavía
  // no se haya releído.
  const direccion = correccion?.email ?? email;

  // Ya lo había confirmado (en otra pestaña o en otro dispositivo): no queda
  // nada por mandar ni por pedir.
  if (confirmado) {
    return (
      <div
        role="status"
        data-testid="aviso-mail"
        className="mb-4 rounded-2xl bg-[var(--suave-campo)] px-4 py-3 text-sm text-ink-soft"
      >
        <p data-testid="aviso-mail-aviso" className="font-medium text-ink">
          {aviso}
        </p>
      </div>
    );
  }

  return (
    <div
      role="status"
      data-testid="aviso-mail"
      className="mb-4 rounded-2xl bg-[var(--suave-campo)] px-4 py-3 text-sm text-ink-soft"
    >
      <p>
        Estamos mandando un mail para confirmar <strong className="ph-no-capture break-words text-ink">{direccion}</strong>. Si no te
        llega en unos minutos, revisá la carpeta de spam y que la dirección esté bien escrita.
      </p>
      {correccion && (
        <p data-testid="aviso-mail-corregido" className="mt-2 font-medium text-ink">
          {correccion.mailSalio ? CORRECCION_SALIO : CORRECCION_SIN_MAIL}
        </p>
      )}
      {pedido && (
        <p data-testid="aviso-mail-pedido" className="mt-2 font-medium text-ink">
          Lo pedimos. Si la dirección es correcta, en unos minutos te llega; si ya te lo mandamos hace poco, puede tardar en salir otro.
        </p>
      )}
      <div className="mt-1 flex flex-wrap gap-x-5">
        {!pedido && (
          <button
            type="button"
            onClick={reenviar}
            disabled={enviando}
            className="inline-flex min-h-11 items-center font-semibold text-primary-text underline underline-offset-2 disabled:opacity-60"
          >
            {enviando ? "Pidiendo…" : "Pedir el mail de nuevo"}
          </button>
        )}
        <button
          type="button"
          onClick={() => setCorrigiendo(true)}
          className="inline-flex min-h-11 items-center font-semibold text-primary-text underline underline-offset-2"
        >
          Corregir la dirección
        </button>
      </div>
      {aviso && (
        <p data-testid="aviso-mail-aviso" className="mt-1 font-medium text-ink">
          {aviso}
        </p>
      )}
      {(limitado || fallo) && (
        <p role="alert" className="mt-1 text-danger-text">
          {limitado ? RATE_LIMITED_MESSAGE : REENVIO_FALLO}
        </p>
      )}
      <CorregirEmail
        open={corrigiendo}
        onClose={() => setCorrigiendo(false)}
        emailActual={direccion}
        alCorregir={(hecha) => {
          // Lo que se dijo de un pedido anterior hablaba de la otra
          // dirección: se borra, y «Pedir el mail de nuevo» vuelve.
          limpiar();
          setCorreccion(hecha);
          setCorrigiendo(false);
        }}
      />
    </div>
  );
}
