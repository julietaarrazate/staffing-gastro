"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { getErrorMessage } from "@/lib/errors";
import { useIdempotencyKeys } from "@/lib/idempotency";
import { MAX_DETALLE, MOTIVOS, enPausa, textoDeLaPausa, textoDeLaResolucion } from "@/lib/problema";
import { reportShiftHref } from "@/lib/support-reference";
import type { MotivoDeProblema, QuienAviso, Shift } from "@/lib/types";
import { Button, Modal } from "@/components/ui";

/**
 * «Hubo un problema» (ADR-0057): cualquiera de las dos partes avisa que un
 * turno empezado salió mal, antes de que se cierre solo.
 *
 * Tres piezas, para que cada pantalla las acomode donde ya pone lo suyo:
 * - `AvisarProblema`: el diálogo (motivo de una lista corta y lo que quiera
 *   contar). Lo que escribe lo lee sólo Oído.
 * - `EstadoDelProblema`: la caja que dice que el turno está en pausa, o cómo
 *   quedó cuando Oído lo resolvió.
 * - `HuboUnProblema`: las dos juntas más el botón discreto, para una tarjeta.
 */

export function AvisarProblema({
  shift,
  soy,
  open,
  onClose,
  onAvisado,
}: {
  shift: Pick<Shift, "id">;
  soy: QuienAviso;
  open: boolean;
  onClose: () => void;
  /** Recarga la lista: el turno ya trae la pausa. También si falló, porque pudo cambiar. */
  onAvisado: () => void | Promise<void>;
}) {
  const { token } = useAuth();
  const [motivo, setMotivo] = useState<MotivoDeProblema | null>(null);
  const [detalle, setDetalle] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { keyFor, clear, clearSiTermino } = useIdempotencyKeys();
  const idError = useId();
  const idAyuda = useId();

  function cerrar() {
    if (enviando) return;
    setError(null);
    onClose();
  }

  async function avisar(e: React.FormEvent) {
    e.preventDefault();
    if (!token || enviando) return;
    if (!motivo) {
      setError("Elegí qué pasó.");
      return;
    }
    const key = `${shift.id}:problem`;
    setEnviando(true);
    setError(null);
    try {
      await api.post(
        `/shifts/${shift.id}/problem`,
        { reason: motivo, detail: detalle.trim() },
        token,
        undefined,
        keyFor(key),
      );
      clear(key);
      setMotivo(null);
      setDetalle("");
      onClose();
      await onAvisado();
    } catch (err) {
      clearSiTermino(key, err);
      setError(getErrorMessage(err, "No pudimos registrar el aviso. Probá de nuevo."));
      await onAvisado();
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal open={open} onClose={cerrar} title="¿Qué pasó en este turno?">
      <form onSubmit={avisar} data-testid="avisar-problema">
        <p className="text-sm text-ink-soft">
          El turno queda en pausa hasta que Oído lo revise: no se cierra ni cambia la reputación de nadie.{" "}
          {soy === "persona" ? "Al comercio" : "A la persona"} le avisamos que hay un aviso, sin lo que escribas acá.
        </p>
        <fieldset className="mt-3">
          <legend className="text-xs font-semibold text-ink-soft">Elegí lo que más se parece</legend>
          <div className="mt-1.5 flex flex-col gap-1.5">
            {MOTIVOS[soy].map(({ valor, texto }) => (
              <label
                key={valor}
                className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-lg border border-line px-3 py-2 text-sm text-ink has-[:checked]:border-ink"
              >
                <input
                  type="radio"
                  name="motivo-del-problema"
                  value={valor}
                  checked={motivo === valor}
                  onChange={() => {
                    setMotivo(valor);
                    setError(null);
                  }}
                  className="h-4 w-4 shrink-0 accent-[var(--color-ink)]"
                />
                {texto}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="mt-3 block text-xs font-semibold text-ink-soft" htmlFor={`${idAyuda}-texto`}>
          Contanos qué pasó (opcional)
        </label>
        <textarea
          id={`${idAyuda}-texto`}
          value={detalle}
          onChange={(e) => setDetalle(e.target.value)}
          maxLength={MAX_DETALLE}
          rows={3}
          aria-describedby={idAyuda}
          className="mt-1 w-full rounded-lg border border-line px-2.5 py-1.5 text-sm"
        />
        <p id={idAyuda} className="mt-1 text-xs text-ink-soft">
          Lo lee sólo el equipo de Oído. Después podés seguir la consulta desde Soporte.
        </p>
        {error && (
          <p id={idError} role="alert" className="mt-2 text-sm text-danger-text">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="surface" size="sm" onClick={cerrar} disabled={enviando}>
            Volver
          </Button>
          <Button type="submit" size="sm" loading={enviando} textoCargando="Enviando…" disabled={enviando}>
            Avisar a Oído
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function EstadoDelProblema({
  shift,
  soy,
  nombreDelOtro = null,
  className = "",
}: {
  shift: Pick<Shift, "id" | "problem_open" | "problem_reported_by" | "problem_resolution">;
  soy: QuienAviso;
  /** El comercio, para la persona; el nombre de pila de la persona, para el comercio. */
  nombreDelOtro?: string | null;
  className?: string;
}) {
  if (enPausa(shift)) {
    const { titulo, detalle } = textoDeLaPausa(shift, soy, nombreDelOtro);
    return (
      <div data-testid="problema-en-pausa" className={`caja-resena rounded-xl bg-surface px-3 py-2.5 ${className}`}>
        <p className="text-sm font-semibold text-ink">{titulo}</p>
        <p className="mt-1 text-xs text-ink-soft">{detalle}</p>
        <p className="mt-1.5">
          <Link
            href={shift.problem_reported_by === soy ? "/support" : reportShiftHref(shift.id)}
            className="text-xs font-semibold text-ink underline underline-offset-2"
          >
            {shift.problem_reported_by === soy ? "Ver mi consulta en Soporte" : "Contar mi versión en Soporte"}
          </Link>
        </p>
      </div>
    );
  }
  const resuelto = textoDeLaResolucion(shift.problem_resolution, soy);
  if (!resuelto) return null;
  return (
    <p data-testid="problema-resuelto" className={`text-xs text-ink-soft ${className}`}>
      {resuelto}
    </p>
  );
}

export default function HuboUnProblema({
  shift,
  soy,
  nombreDelOtro = null,
  onChanged,
  className = "",
}: {
  shift: Shift;
  soy: QuienAviso;
  nombreDelOtro?: string | null;
  onChanged: () => void | Promise<void>;
  className?: string;
}) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <EstadoDelProblema shift={shift} soy={soy} nombreDelOtro={nombreDelOtro} className={className} />
      {shift.can_report_problem === true && (
        <p className={`text-center ${className}`}>
          <button
            type="button"
            onClick={() => setAbierto(true)}
            className="min-h-[32px] text-xs font-semibold text-ink-soft underline underline-offset-2 hover:text-ink"
          >
            Hubo un problema
          </button>
        </p>
      )}
      <AvisarProblema
        shift={shift}
        soy={soy}
        open={abierto}
        onClose={() => setAbierto(false)}
        onAvisado={onChanged}
      />
    </>
  );
}
