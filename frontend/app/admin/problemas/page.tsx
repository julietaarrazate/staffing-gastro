"use client";

// «Problemas en turnos» (ADR-0057): los turnos que quedaron en pausa porque una
// de las dos partes avisó que salió mal. Acá la administración ve quién avisó y
// por qué, lee la consulta, y lo cierra con uno de cuatro resultados. Mientras
// no lo resuelve, el turno no se cierra ni le cambia la reputación a nadie; a
// los 7 días se cierra solo, sin efectos.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import { formatAgo, formatShiftStartPhrase, formatShiftTime, formatShiftWhen } from "@/lib/datetime";
import { formatMoney } from "@/lib/pay";
import { RESULTADOS } from "@/lib/problema";
import { SKILL_LABELS } from "@/lib/types";
import type { ResultadoDeProblema, ShiftProblem } from "@/lib/types";
import { Button, EmptyState, ErrorBanner, Modal, Skeleton, useToast } from "@/components/ui";
import { CheckCircleIcon } from "@/components/icons";
import { AdminHeading } from "@/components/admin/AdminStats";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { useAdminInbox } from "@/components/admin/AdminInbox";
import { useEsCompu } from "@/lib/use-es-compu";

function Persona({ nombre, userId, respaldo }: { nombre: string | null; userId: string | null; respaldo: string }) {
  const texto = nombre ?? respaldo;
  if (!userId) return <span className="font-semibold">{texto}</span>;
  return (
    <Link href={`/admin/personas/${userId}`} className="font-semibold underline underline-offset-2">
      {texto}
    </Link>
  );
}

function Problema({
  problema,
  ocupado,
  compu,
  onElegir,
}: {
  problema: ShiftProblem;
  ocupado: boolean;
  compu: boolean;
  onElegir: (resultado: ResultadoDeProblema) => void;
}) {
  const avisoLaPersona = problema.reported_by === "persona";
  const salida = problema.check_out_at
    ? `${formatShiftTime(problema.check_out_at)}${
        problema.check_out_by === "comercio"
          ? " (la marcó el comercio)"
          : problema.check_out_by === "oido"
            ? " (la marcó Oído)"
            : ""
      }`
    : "sin marcar";
  return (
    <li className="py-4" data-testid="problema-en-turno">
      <p className="text-sm font-semibold text-ink">
        {problema.title ?? SKILL_LABELS[problema.position]} · {formatShiftWhen(problema.start_at, problema.end_at)}
      </p>
      <p className="mt-1 text-sm text-ink">
        <Persona nombre={problema.worker_name} userId={problema.worker_user_id} respaldo="La persona" /> en{" "}
        <Persona nombre={problema.company_name} userId={problema.company_user_id} respaldo="el comercio" /> ·{" "}
        {formatMoney(problema.pay_amount, "ARS")}
      </p>
      <p className="mt-1 text-sm text-ink-soft">
        Llegada: {problema.check_in_at ? formatShiftTime(problema.check_in_at) : "sin marcar"} · Salida: {salida}
      </p>
      <p className="mt-2 text-sm text-ink">
        <span className="font-semibold">Avisó {avisoLaPersona ? "quien lo trabajó" : "el comercio"}</span>{" "}
        {formatAgo(problema.reported_at)}: {problema.reason_label ?? "sin motivo"}.
      </p>
      <p className="mt-1 text-sm text-ink-soft">
        {avisoLaPersona ? "El comercio" : "La persona"} puede contar su versión por Soporte hasta{" "}
        {formatShiftStartPhrase(problema.respond_by)}. Si nadie lo resuelve, se cierra solo{" "}
        {formatShiftStartPhrase(problema.closes_alone_at)}, sin cambios para ninguna de las dos.
      </p>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {problema.ticket_id && (
          <Link href={`/support/${problema.ticket_id}`} className="font-semibold text-ink underline underline-offset-2">
            Leer la consulta de quien avisó
          </Link>
        )}
        <Link href="/admin/support" className="font-semibold text-ink underline underline-offset-2">
          Ver las demás consultas
        </Link>
      </p>
      {/* En el celular van una debajo de la otra y «quietas»: el botón liso,
          blanco sobre la tarjeta blanca, no se leía como botón. Ninguna va en
          tomate: las cuatro pesan lo mismo hasta confirmar. */}
      <p className="mt-3 text-xs font-semibold text-ink-soft" id={`cerrar-${problema.shift_id}`}>
        Cómo cerrarlo
      </p>
      <div
        className={`mt-1.5 flex gap-2 ${compu ? "flex-wrap" : "flex-col"}`}
        role="group"
        aria-labelledby={`cerrar-${problema.shift_id}`}
      >
        {RESULTADOS.map(({ valor, texto }) => (
          <Button
            key={valor}
            size="sm"
            variant="surface"
            className={compu ? "" : "boton-quieto"}
            disabled={ocupado}
            onClick={() => onElegir(valor)}
          >
            {texto}
          </Button>
        ))}
      </div>
    </li>
  );
}

export default function AdminProblemasPage() {
  const { token } = useAuth();
  const toast = useToast();
  const { reload: recargarPendientes } = useAdminInbox();
  const [problemas, setProblemas] = useState<ShiftProblem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elegido, setElegido] = useState<{ problema: ShiftProblem; resultado: ResultadoDeProblema } | null>(null);
  const [resolviendo, setResolviendo] = useState(false);
  const compu = useEsCompu();

  const cargar = useCallback(async () => {
    if (!token) return;
    try {
      setProblemas(await api.get<ShiftProblem[]>("/admin/shift-problems", token));
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err, "No se pudieron cargar los avisos de problema"));
    }
  }, [token]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function resolver() {
    if (!token || !elegido || resolviendo) return;
    setResolviendo(true);
    try {
      await api.post(
        `/admin/shift-problems/${elegido.problema.shift_id}/resolve`,
        { resolution: elegido.resultado },
        token,
      );
      toast("Listo: el turno quedó cerrado y les avisamos a las dos partes.", "success");
    } catch (err) {
      toast(getErrorMessage(err, "No se pudo resolver. Probá de nuevo."), "error");
    } finally {
      setElegido(null);
      setResolviendo(false);
      // Aunque falle: otra admin pudo resolverlo, o se cerró solo.
      await cargar();
      recargarPendientes();
    }
  }

  const encabezado = (
    <AdminHeading
      title="Problemas en turnos"
      subtitle="Turnos en pausa porque una de las dos partes avisó que salió mal."
      volver={{ href: "/admin", label: "Hoy" }}
    />
  );
  const lista =
    problemas === null && !error ? (
      <Skeleton className="h-40 w-full" />
    ) : problemas && problemas.length === 0 ? (
      <EmptyState
        icon={<CheckCircleIcon size={22} />}
        title="No hay turnos en pausa"
        queHacer="Cuando una persona o un comercio avise que un turno salió mal, aparece acá para que lo resuelvas."
      />
    ) : (
      <ul className="divide-y divide-line">
        {(problemas ?? []).map((problema) => (
          <Problema
            key={problema.shift_id}
            problema={problema}
            ocupado={resolviendo}
            compu={compu}
            onElegir={(resultado) => setElegido({ problema, resultado })}
          />
        ))}
      </ul>
    );
  const opcion = elegido ? RESULTADOS.find((r) => r.valor === elegido.resultado) : null;
  const confirmar = (
    <Modal
      open={elegido !== null}
      onClose={() => {
        if (!resolviendo) setElegido(null);
      }}
      title={opcion ? `¿Cerrarlo como «${opcion.texto}»?` : undefined}
    >
      <p className="text-sm text-ink-soft">
        {opcion?.efecto} Les avisamos a las dos partes cómo quedó. No se puede deshacer.
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="surface" size="sm" disabled={resolviendo} onClick={() => setElegido(null)}>
          Volver
        </Button>
        <Button size="sm" loading={resolviendo} disabled={resolviendo} onClick={() => void resolver()}>
          Sí, cerrarlo así
        </Button>
      </div>
    </Modal>
  );

  if (compu) {
    return (
      <div className="admin-grilla admin-grilla-alta">
        {encabezado}
        {error && (
          <div className="admin-c12">
            <ErrorBanner message={error} onRetry={() => void cargar()} />
          </div>
        )}
        <TarjetaAdmin className="admin-c12">{lista}</TarjetaAdmin>
        {confirmar}
      </div>
    );
  }
  return (
    <div>
      {encabezado}
      {error && (
        <div className="mt-4">
          <ErrorBanner message={error} onRetry={() => void cargar()} />
        </div>
      )}
      <div className="tarjeta-suave mt-5 px-5 py-2">{lista}</div>
      {confirmar}
    </div>
  );
}
