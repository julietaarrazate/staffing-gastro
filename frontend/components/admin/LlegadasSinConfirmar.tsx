"use client";

// Llegadas avisadas sin ubicación que esperan a la administración (ADR-0061):
// el comercio no contestó, o dijo «Todavía no llegó» sin tiempo por delante.
//
// La llegada se marca con la ubicación del teléfono. Cuando el teléfono no
// logra ubicarse, la persona avisa que llegó y el comercio lo confirma. Si el
// comercio no contesta, a la hora en que hubiera caído la ausencia automática
// el turno no queda como ausencia: pasa a esta lista, para que la
// administración diga si llegó. A los 7 días se cierra solo, sin efectos.
//
// Va en «Problemas» porque es la misma idea: un turno que espera que alguien
// lo destrabe. Sin llegadas en revisión no dibuja nada.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import { formatShiftStartPhrase, formatShiftTime, formatShiftWhen } from "@/lib/datetime";
import { SKILL_LABELS } from "@/lib/types";
import type { ArrivalReview } from "@/lib/types";
import { Button, ErrorBanner, Modal, useToast } from "@/components/ui";
import { TarjetaPapel } from "@/components/admin/BloqueAdmin";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";

/** El nombre de una de las partes, con enlace a su ficha si se sabe quién es. */
export function Persona({ nombre, userId, respaldo }: { nombre: string | null; userId: string | null; respaldo: string }) {
  const texto = nombre ?? respaldo;
  if (!userId) return <span className="font-semibold">{texto}</span>;
  return (
    <Link href={`/admin/personas/${userId}`} className="py-3 font-semibold underline underline-offset-2 lg:py-0">
      {texto}
    </Link>
  );
}

function Llegada({
  llegada,
  ocupado,
  onElegir,
}: {
  llegada: ArrivalReview;
  ocupado: boolean;
  onElegir: (llego: boolean) => void;
}) {
  return (
    <>
      <p className="text-sm font-semibold text-ink">
        {llegada.title ?? SKILL_LABELS[llegada.position]} · {formatShiftWhen(llegada.start_at, llegada.end_at)}
      </p>
      <p className="mt-1 text-sm text-ink">
        <Persona nombre={llegada.worker_name} userId={llegada.worker_user_id} respaldo="La persona" /> en{" "}
        <Persona nombre={llegada.company_name} userId={llegada.company_user_id} respaldo="el comercio" />
      </p>
      <p className="mt-2 text-sm text-ink">
        <span className="font-semibold">Avisó que llegó a las {formatShiftTime(llegada.reported_at)}</span> y su teléfono
        no pudo ubicarse.{" "}
        {llegada.declined_at ? (
          <span data-testid="comercio-dijo-que-no">
            A las {formatShiftTime(llegada.declined_at)} el comercio dijo que todavía no había llegado.
          </span>
        ) : (
          "El comercio no contestó."
        )}
      </p>
      {llegada.worker_arrival_reports > 1 && (
        <p className="mt-1 text-sm text-ink-soft">
          Ya avisó sin ubicación {llegada.worker_arrival_reports} veces, contando ésta.
        </p>
      )}
      <p className="mt-1 text-sm text-ink-soft">
        Si nadie lo resuelve, se cierra solo {formatShiftStartPhrase(llegada.closes_alone_at)}, sin cambios para ninguna
        de las dos.
      </p>
      {/* Ninguna va en tomate: las dos pesan lo mismo hasta confirmar. */}
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Qué pasó">
        <Button size="sm" variant="surface" className="max-lg:min-h-11!" disabled={ocupado} onClick={() => onElegir(true)}>
          Sí, llegó
        </Button>
        <Button size="sm" variant="surface" className="max-lg:min-h-11!" disabled={ocupado} onClick={() => onElegir(false)}>
          No se presentó
        </Button>
      </div>
    </>
  );
}

const BAJADA =
  "La persona avisó que llegó, su teléfono no pudo ubicarse y el comercio no lo confirmó. Falta que digas si llegó.";

export default function LlegadasSinConfirmar({
  compu,
  onResuelta,
  onCantidad,
}: {
  compu: boolean;
  onResuelta?: () => void;
  /** Cuántas hay, cada vez que se sabe: la pantalla no dice «todo al día» con una pendiente. */
  onCantidad?: (n: number) => void;
}) {
  const { token } = useAuth();
  const toast = useToast();
  const [llegadas, setLlegadas] = useState<ArrivalReview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elegida, setElegida] = useState<{ llegada: ArrivalReview; llego: boolean } | null>(null);
  // El cartel conserva su texto mientras se cierra.
  const [ultima, setUltima] = useState<{ llegada: ArrivalReview; llego: boolean } | null>(null);
  const [resolviendo, setResolviendo] = useState(false);

  const cargar = useCallback(async () => {
    if (!token) return;
    try {
      setLlegadas(await api.get<ArrivalReview[]>("/admin/arrival-reviews", token));
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err, "No se pudieron cargar las llegadas sin confirmar"));
    }
  }, [token]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    if (elegida) setUltima(elegida);
  }, [elegida]);

  const cantidad = llegadas?.length ?? null;
  useEffect(() => {
    if (cantidad !== null) onCantidad?.(cantidad);
  }, [cantidad, onCantidad]);

  async function resolver() {
    if (!token || !elegida || resolviendo) return;
    setResolviendo(true);
    try {
      await api.post(`/admin/arrival-reviews/${elegida.llegada.shift_id}/resolve`, { arrived: elegida.llego }, token);
      toast(
        elegida.llego
          ? "Listo: la llegada quedó registrada y le avisamos a la persona."
          : "Listo: quedó como ausencia y les avisamos a las dos partes.",
        "success",
      );
    } catch (err) {
      toast(getErrorMessage(err, "No se pudo resolver. Probá de nuevo."), "error");
    } finally {
      setElegida(null);
      setResolviendo(false);
      // Aunque falle: el comercio pudo contestar mientras tanto.
      await cargar();
      onResuelta?.();
    }
  }

  if (error) {
    return (
      <div className={compu ? "admin-c12" : "mt-3"}>
        <ErrorBanner message={error} onRetry={() => void cargar()} />
      </div>
    );
  }
  if (!llegadas || llegadas.length === 0) return null;

  const nombre = ultima?.llegada.worker_name ?? "la persona";
  const confirmar = (
    <Modal
      open={elegida !== null}
      onClose={() => {
        if (!resolviendo) setElegida(null);
      }}
      title={ultima?.llego ? "¿Confirmás que llegó?" : "¿Marcarla como ausente?"}
    >
      <p className="text-sm text-ink-soft">
        {ultima?.llego
          ? `La llegada de ${nombre} queda con la hora en que avisó (${ultima ? formatShiftTime(ultima.llegada.reported_at) : ""}) y el turno sigue. Le avisamos.`
          : `A ${nombre} le cuenta una ausencia, y el turno vuelve a buscar personal o queda sin cubrir si ya no hay tiempo. Les avisamos a las dos partes.`}{" "}
        No se puede deshacer.
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="surface" size="sm" className="max-lg:min-h-11!" disabled={resolviendo} onClick={() => setElegida(null)}>
          Volver
        </Button>
        <Button size="sm" className="max-lg:min-h-11!" loading={resolviendo} disabled={resolviendo} onClick={() => void resolver()}>
          {ultima?.llego ? "Sí, llegó" : "Sí, no se presentó"}
        </Button>
      </div>
    </Modal>
  );

  if (compu) {
    return (
      <TarjetaAdmin className="admin-c12" titulo="Llegadas sin confirmar" testId="llegadas-sin-confirmar">
        <p className="text-sm text-ink-soft">{BAJADA}</p>
        <ul className="divide-y divide-line">
          {llegadas.map((llegada) => (
            <li key={llegada.shift_id} className="py-4" data-testid="llegada-sin-confirmar">
              <Llegada llegada={llegada} ocupado={resolviendo} onElegir={(llego) => setElegida({ llegada, llego })} />
            </li>
          ))}
        </ul>
        {confirmar}
      </TarjetaAdmin>
    );
  }
  return (
    <section className="mt-3" aria-labelledby="llegadas-sin-confirmar-titulo" data-testid="llegadas-sin-confirmar">
      <h2 id="llegadas-sin-confirmar-titulo" className="px-1 text-fila font-bold text-ink">
        Llegadas sin confirmar
      </h2>
      <p className="mt-1 px-1 text-sm text-ink-soft">{BAJADA}</p>
      <ul className="mt-3 flex flex-col gap-3">
        {llegadas.map((llegada) => (
          <li key={llegada.shift_id} data-testid="llegada-sin-confirmar">
            <TarjetaPapel className="p-4">
              <Llegada llegada={llegada} ocupado={resolviendo} onElegir={(llego) => setElegida({ llegada, llego })} />
            </TarjetaPapel>
          </li>
        ))}
      </ul>
      {confirmar}
    </section>
  );
}
