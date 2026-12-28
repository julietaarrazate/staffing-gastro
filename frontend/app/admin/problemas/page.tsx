"use client";

// «Problemas en turnos» (ADR-0057): los turnos que quedaron en pausa porque una
// de las dos partes avisó que salió mal. Acá la administración ve quién avisó y
// por qué, lee la consulta, y lo cierra con uno de cuatro resultados. Mientras
// no lo resuelve, el turno no se cierra ni le cambia la reputación a nadie; a
// los 7 días se cierra solo, sin efectos.
//
// Arriba, sólo si hay alguna, las llegadas avisadas sin ubicación que el
// comercio no contestó (ADR-0061): `LlegadasSinConfirmar`.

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
import {
  BOTON_LISO,
  Button,
  CuadroPapel,
  EmptyState,
  ErrorBanner,
  Modal,
  Renglon,
  Skeleton,
  useToast,
} from "@/components/ui";
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  StoreIcon,
  UserXIcon,
} from "@/components/icons";
import BloqueAdmin, { Etiqueta, TarjetaPapel } from "@/components/admin/BloqueAdmin";
import { AdminHeading } from "@/components/admin/AdminStats";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { useAdminInbox } from "@/components/admin/AdminInbox";
import LlegadasSinConfirmar, { Persona } from "@/components/admin/LlegadasSinConfirmar";
import { useEsCompu } from "@/lib/use-es-compu";

type FilaDeProblema = {
  problema: ShiftProblem;
  ocupado: boolean;
  onElegir: (resultado: ResultadoDeProblema) => void;
};

function salidaDe(problema: ShiftProblem): string {
  return problema.check_out_at
    ? `${formatShiftTime(problema.check_out_at)}${
        problema.check_out_by === "comercio"
          ? " (la marcó el comercio)"
          : problema.check_out_by === "oido"
            ? " (la marcó Oído)"
            : ""
      }`
    : "sin marcar";
}

/** La tarjeta de la compu (ADR-0033). */
function Problema({ problema, ocupado, onElegir }: FilaDeProblema) {
  const avisoLaPersona = problema.reported_by === "persona";
  const salida = salidaDe(problema);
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
      {/* Ninguna va en tomate: las cuatro pesan lo mismo hasta confirmar. */}
      <p className="mt-3 text-xs font-semibold text-ink-soft" id={`cerrar-${problema.shift_id}`}>
        Cómo cerrarlo
      </p>
      <div
        className="mt-1.5 flex flex-wrap gap-2"
        role="group"
        aria-labelledby={`cerrar-${problema.shift_id}`}
      >
        {RESULTADOS.map(({ valor, texto }) => (
          <Button
            key={valor}
            size="sm"
            variant="surface"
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

const ICONO_DE_SALIDA: Record<ResultadoDeProblema, typeof CheckIcon> = {
  trabajado: CheckIcon,
  parcial: ClockIcon,
  persona_se_fue: UserXIcon,
  comercio_no_dejo: StoreIcon,
};

/** Celular y tablet: lo que pasó en una tarjeta y, abajo, las cuatro salidas en renglones. */
function ProblemaPapel({ problema, ocupado, onElegir }: FilaDeProblema) {
  const avisoLaPersona = problema.reported_by === "persona";
  const idCerrar = `cerrar-${problema.shift_id}`;
  return (
    <li data-testid="problema-en-turno">
      <TarjetaPapel className="p-4">
        <div className="flex items-start gap-3">
          <CuadroPapel>
            <AlertTriangleIcon size={19} />
          </CuadroPapel>
          {/* El pago baja de renglón si no entra al lado. */}
          <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-3 gap-y-1">
            <p className="min-w-[min(100%,11rem)] flex-1 text-fila font-bold leading-snug text-ink">
              {problema.title ?? SKILL_LABELS[problema.position]} · {formatShiftWhen(problema.start_at, problema.end_at)}
            </p>
            <p className="text-fila font-black tabular-nums text-ink">{formatMoney(problema.pay_amount, "ARS")}</p>
          </div>
        </div>
        <p className="mt-2 text-sm text-ink">
          <Persona nombre={problema.worker_name} userId={problema.worker_user_id} respaldo="La persona" /> en{" "}
          <Persona nombre={problema.company_name} userId={problema.company_user_id} respaldo="el comercio" />
        </p>
        <p className="mt-2.5 flex flex-wrap gap-1.5">
          <Etiqueta>Llegada: {problema.check_in_at ? formatShiftTime(problema.check_in_at) : "sin marcar"}</Etiqueta>
          <Etiqueta>Salida: {salidaDe(problema)}</Etiqueta>
        </p>
        <p className="mt-3 rounded-2xl bg-surface px-4 py-3 text-sm text-ink">
          <span className="font-semibold">Avisó {avisoLaPersona ? "quien lo trabajó" : "el comercio"}</span>{" "}
          {formatAgo(problema.reported_at)}: {problema.reason_label ?? "sin motivo"}.
        </p>
        <p className="mt-3 text-sm text-ink-soft">
          {avisoLaPersona ? "El comercio" : "La persona"} puede contar su versión por Soporte hasta{" "}
          {formatShiftStartPhrase(problema.respond_by)}. Si nadie lo resuelve, se cierra solo{" "}
          {formatShiftStartPhrase(problema.closes_alone_at)}, sin cambios para ninguna de las dos.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {problema.ticket_id && (
            <Link href={`/support/${problema.ticket_id}`} className={`boton ${BOTON_LISO} active:scale-100! min-h-11! flex-1 basis-36 px-3 py-2 text-center text-sm`}>
              Leer la consulta de quien avisó
            </Link>
          )}
          <Link href="/admin/support" className={`boton ${BOTON_LISO} active:scale-100! min-h-11! flex-1 basis-36 px-3 py-2 text-center text-sm`}>
            Ver las demás consultas
          </Link>
        </div>
      </TarjetaPapel>
      <p className="mt-4 px-1 text-xs font-semibold text-ink-soft" id={idCerrar}>
        Cómo cerrarlo
      </p>
      {/* Ninguna va en tomate: las cuatro pesan lo mismo hasta confirmar. */}
      <TarjetaPapel className="mt-1.5 px-3">
        <fieldset disabled={ocupado} className="min-w-0">
          <div role="group" aria-labelledby={idCerrar}>
            <ul className="divide-y divide-line">
              {RESULTADOS.map(({ valor, texto }) => {
                const Icono = ICONO_DE_SALIDA[valor];
                return (
                  <Renglon
                    key={valor}
                    aria-haspopup="dialog"
                    onTocar={() => onElegir(valor)}
                    icono={
                      <CuadroPapel>
                        <Icono size={19} />
                      </CuadroPapel>
                    }
                    titulo={texto}
                    derecha={<ChevronRightIcon size={18} aria-hidden="true" className="text-ink-soft" />}
                  />
                );
              })}
            </ul>
          </div>
        </fieldset>
      </TarjetaPapel>
    </li>
  );
}

/** Cuánto falta, en la unidad que se entiende de un vistazo. */
function cuantoFalta(iso: string): string {
  const min = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60_000));
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.floor(min / 60)} h`;
  return `${Math.floor(min / (24 * 60))} días`;
}

export default function AdminProblemasPage() {
  const { token } = useAuth();
  const toast = useToast();
  const { reload: recargarPendientes } = useAdminInbox();
  const [problemas, setProblemas] = useState<ShiftProblem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elegido, setElegido] = useState<{ problema: ShiftProblem; resultado: ResultadoDeProblema } | null>(null);
  const [resolviendo, setResolviendo] = useState(false);
  // Llegadas avisadas sin confirmar (ADR-0061): con alguna pendiente, la
  // pantalla no dice que no hay nada.
  const [llegadas, setLlegadas] = useState(0);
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

  const bajada = "Turnos en pausa porque una de las dos partes avisó que salió mal.";
  const encabezado = (
    // En el celular y la tablet la bajada va en el bloque: con «volver», el cielo la repetía.
    <AdminHeading title="Problemas en turnos" subtitle={compu ? bajada : undefined} volver={{ href: "/admin", label: "Hoy" }} />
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
            onElegir={(resultado) => setElegido({ problema, resultado })}
          />
        ))}
      </ul>
    );
  // Sin problemas pero con llegadas pendientes: el «no hay nada» sobra.
  const soloLlegadas = problemas !== null && problemas.length === 0 && llegadas > 0;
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
        <Button variant="surface" size="sm" className="max-lg:min-h-11!" disabled={resolviendo} onClick={() => setElegido(null)}>
          Volver
        </Button>
        <Button size="sm" className="max-lg:min-h-11!" loading={resolviendo} disabled={resolviendo} onClick={() => void resolver()}>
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
        <LlegadasSinConfirmar compu onResuelta={recargarPendientes} onCantidad={setLlegadas} />
        {!soloLlegadas && <TarjetaAdmin className="admin-c12">{lista}</TarjetaAdmin>}
        {confirmar}
      </div>
    );
  }
  // El más cercano a cerrarse solo: es el plazo que corre para la administración.
  const primero = (problemas ?? []).map((p) => p.closes_alone_at).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  const cifras = [
    { valor: problemas?.length ?? null, rotulo: "En pausa" },
    ...(problemas?.length === 0
      ? []
      : [{ valor: primero ? cuantoFalta(primero) : null, rotulo: "Para que se cierre solo" }]),
    ...(llegadas > 0 ? [{ valor: llegadas, rotulo: llegadas === 1 ? "Llegada sin confirmar" : "Llegadas sin confirmar" }] : []),
  ];
  return (
    <div>
      {encabezado}
      <BloqueAdmin titulo="Problemas" bajada={bajada} cifras={cifras} />
      <LlegadasSinConfirmar compu={false} onResuelta={recargarPendientes} onCantidad={setLlegadas} />
      {error && (
        <div className="mt-3">
          <ErrorBanner message={error} onRetry={() => void cargar()} />
        </div>
      )}
      {problemas === null ? (
        !error && <div className="mt-3">{lista}</div>
      ) : soloLlegadas ? null : problemas.length === 0 ? (
        <TarjetaPapel className="mt-3 pb-8 [&>[data-estado-vacio]]:mt-0 [&>[data-estado-vacio]]:pt-8">{lista}</TarjetaPapel>
      ) : (
        <ul className="mt-3 flex flex-col gap-6">
          {problemas.map((problema) => (
            <ProblemaPapel
              key={problema.shift_id}
              problema={problema}
              ocupado={resolviendo}
              onElegir={(resultado) => setElegido({ problema, resultado })}
            />
          ))}
        </ul>
      )}
      {confirmar}
    </div>
  );
}
