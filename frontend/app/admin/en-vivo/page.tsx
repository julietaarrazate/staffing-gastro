"use client";

// "Turnos en vivo" (paso 3 del panel de admin ordenado, 2026-10-20): responde
// "¿qué turno se está quedando sin cubrir ahora?". Lista lo publicado que
// todavía no tiene a nadie confirmado, lo más urgente primero, y se actualiza
// sola cada 30 segundos mientras la pestaña está a la vista. No hay canal de
// WebSocket para el admin; el polling alcanza para una pantalla que se mira.

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import { sinGenteCerca } from "@/lib/alcance";
import { formatShiftTime, formatShiftWhen } from "@/lib/datetime";
import { SKILL_LABELS } from "@/lib/types";
import type { LiveShift, LiveShiftsBoard } from "@/lib/types";
import {
  Badge,
  Button,
  CardSkeletons,
  EmptyState,
  ErrorBanner,
  SegmentedControl,
} from "@/components/ui";
import { CheckCircleIcon, ClockIcon, FlameIcon, UsersIcon } from "@/components/icons";
import { AdminHeading } from "@/components/admin/AdminStats";
import { AdminBajadaExtra, AdminCola } from "@/components/admin/PantallaAdmin";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { useEsCompu } from "@/lib/use-es-compu";
import { LIVE_REFRESH_MS, PROMISE_MINUTES, formatMinutesOpen } from "@/components/admin/live";
import { plural } from "@/lib/format";

type Filter = "todos" | "urgentes" | "sin-gente" | "ausencias";

const QUERY: Record<Filter, string> = {
  todos: "",
  urgentes: "?urgent=true",
  "sin-gente": "?nobody_near=true",
  ausencias: "?no_shows=true",
};

const EMPTY_TEXT: Record<Filter, { title: string; subtitle: string }> = {
  todos: {
    title: "Nada esperando",
    subtitle: "Todos los turnos publicados tienen a alguien confirmado. La lista se actualiza sola: si uno se queda sin gente, aparece acá.",
  },
  urgentes: {
    title: "Sin urgentes ahora",
    subtitle: "Ningún turno urgente está sin cubrir. Si aparece uno, lo ves acá sin recargar.",
  },
  "sin-gente": {
    title: "Todos con gente cerca",
    subtitle: "Cada turno abierto tuvo a quién avisarle. Si se publica uno sin nadie cerca, lo ves acá sin recargar.",
  },
  ausencias: {
    title: "Sin ausencias hoy",
    subtitle: "Nadie faltó a un turno hoy. Si alguien falta, aparece acá sin recargar.",
  },
};

function filterFromUrl(): Filter {
  if (typeof window === "undefined") return "todos";
  const value = new URLSearchParams(window.location.search).get("filtro");
  return value === "urgentes" || value === "sin-gente" || value === "ausencias" ? value : "todos";
}

function LiveShiftCard({ shift, showAbsence, compu = false }: { shift: LiveShift; showAbsence: boolean; compu?: boolean }) {
  const assigned = shift.status === "asignado";
  const late = !assigned && shift.minutes_open > PROMISE_MINUTES;
  const href = shift.company_user_id ? `/admin/personas/${shift.company_user_id}` : null;
  const Contenedor = (href ? Link : "div") as React.ElementType;
  const where = [SKILL_LABELS[shift.position] ?? shift.position, shift.company_name, shift.city]
    .filter(Boolean)
    .join(" · ");
  return (
    // ADR-0033: desde `lg` una tarjeta de la grilla de 3; el título y la línea
    // del local se parten en vez de cortarse.
    // ADR-0033; 2026-12-20 (ADM-04): la tarjeta lleva a la ficha del comercio
    // en Personas, que es donde se lo llama o se ve su historial.
    <Contenedor
      {...(href ? { href } : {})}
      className={`${compu ? "tarjeta-compu" : "tarjeta-suave min-w-0 p-4 sm:p-5"}${href ? " block" : ""}`}
    >
      <div className="flex min-w-0 items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className={`${compu ? "break-words" : "truncate"} font-semibold text-ink`}>
            {shift.title || SKILL_LABELS[shift.position] || "Turno"}
          </p>
          <p className={`mt-0.5 ${compu ? "break-words" : "truncate"} text-sm text-ink-soft`}>{where}</p>
          <p className="mt-1.5 flex items-center gap-1.5 text-sm text-ink-soft">
            <ClockIcon size={14} />
            {formatShiftWhen(shift.start_at, shift.end_at)}
          </p>
        </div>
        <div className="shrink-0 text-right">
          {showAbsence ? (
            <>
              <p className="text-2xl font-extrabold tabular-nums text-danger-text">
                {formatShiftTime(shift.no_show_at as string)}
              </p>
              <p className="text-xs font-medium text-ink-soft">ausencia</p>
            </>
          ) : (
            <>
              <p
                className={`text-2xl font-extrabold tabular-nums ${late ? "text-danger-text" : "text-ink"}`}
              >
                {formatMinutesOpen(shift.minutes_open)}
              </p>
              <p className="text-xs font-medium text-ink-soft">
                {assigned ? "publicado" : "sin cubrir"}
              </p>
            </>
          )}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {shift.urgent && (
          <Badge tone="danger" icon={<FlameIcon size={12} />}>
            Urgente
          </Badge>
        )}
        {/* A cuánta gente cerca se le avisó (ADR-0054). Sin el dato, nada. */}
        {sinGenteCerca(shift) ? (
          <Badge tone="warning">Sin gente cerca</Badge>
        ) : (
          shift.notified_count != null && (
            <Badge tone="neutral">{plural(shift.notified_count, "persona avisada", "personas avisadas")}</Badge>
          )
        )}
        <Badge tone="neutral">{assigned ? "Asignado, falta que confirme" : "Buscando"}</Badge>
        <Badge tone="neutral" icon={<UsersIcon size={12} />}>
          {plural(shift.applications, "postulación", "postulaciones")}
        </Badge>
      </div>
      {href && <p className="mt-3 text-sm font-semibold text-ink underline underline-offset-2">Ver ficha del comercio</p>}
    </Contenedor>
  );
}

export default function AdminLiveShiftsPage() {
  const { token } = useAuth();
  const [filter, setFilter] = useState<Filter>("todos");
  const [board, setBoard] = useState<LiveShiftsBoard | null>(null);
  const loaded = board !== null;
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const filterRef = useRef<Filter>(filter);
  const filtersRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fromUrl = filterFromUrl();
    filterRef.current = fromUrl;
    setFilter(fromUrl);
  }, []);

  // En un celular el filtro elegido puede quedar fuera de la tira (y las cuentas de
  // las etiquetas la ensanchan al cargar): se lo trae a la vista.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      // La tira que scrollea es el contenedor (desde las pestañas con raya,
      // 2026-11-19: las pestañas miden lo que su nombre y el contenedor le
      // deja aire al contorno de foco), no la fila de botones.
      const track = filtersRef.current;
      const button = track?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!button || !track) return;
      const overflow = button.getBoundingClientRect().right - track.getBoundingClientRect().right;
      if (overflow > 0) track.scrollLeft += overflow + 4;
    });
    return () => cancelAnimationFrame(frame);
  }, [filter, loaded]);

  const load = useCallback(async () => {
    if (!token) return;
    const requested = filterRef.current;
    setRefreshing(true);
    try {
      const data = await api.get<LiveShiftsBoard>(`/admin/live-shifts${QUERY[requested]}`, token);
      // Si el filtro cambió mientras viajaba la respuesta, se descarta.
      if (filterRef.current === requested) {
        setBoard(data);
        setError(null);
      }
    } catch (err) {
      setError(getErrorMessage(err, "No se pudieron cargar los turnos en vivo"));
    } finally {
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    filterRef.current = filter;
    void load();
  }, [filter, load]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void load();
    };
    const id = window.setInterval(tick, LIVE_REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  const changeFilter = (next: Filter) => {
    setBoard(null);
    setFilter(next);
    const url = next === "todos" ? window.location.pathname : `?filtro=${next}`;
    window.history.replaceState(null, "", url);
  };

  const counts = board ?? { total: 0, urgent: 0, nobody_near: 0, no_shows: 0 };
  // Un servidor que todavía no conoce este filtro lo ignora y contesta todos: no
  // se ofrece, y si se llegó por un enlace, lo que se ve es «Todos».
  const conSinGente = counts.nobody_near !== undefined;
  const filtroVisible: Filter = filter === "sin-gente" && !conSinGente ? "todos" : filter;
  const label = (text: string, n: number) => (board ? `${text} (${n})` : text);

  const compu = useEsCompu();
  const encabezado = (
    <AdminHeading
      title="Turnos en vivo"
      subtitle="Lo publicado que todavía no tiene a nadie confirmado, lo más urgente primero."
    />
  );
  const filtros = (
    <div
      ref={filtersRef}
      className={compu ? "" : "no-scrollbar -mx-1 -my-1 min-w-0 scroll-px-2 overflow-x-auto px-1 py-1 sm:w-[34rem]"}
    >
      <SegmentedControl<Filter>
        className={compu ? "" : "w-max min-w-full"}
        variante={compu ? "segmentado" : "raya"}
        value={filtroVisible}
        onChange={changeFilter}
        options={[
          { value: "todos", label: label("Todos", counts.total) },
          { value: "urgentes", label: label("Urgentes", counts.urgent) },
          ...(conSinGente
            ? [{ value: "sin-gente" as const, label: label("Sin gente cerca", counts.nobody_near ?? 0) }]
            : []),
          {
            value: "ausencias",
            label: label("Ausencias", counts.no_shows ?? 0),
          },
        ]}
      />
    </div>
  );
  const actualizar = (
    <Button variant="surface" size="sm" onClick={() => void load()} disabled={refreshing}>
      Actualizar
    </Button>
  );
  const topeVivo =
    board &&
    filter !== "ausencias" &&
    board.limit != null &&
    board.limit > 0 &&
    (board.shown_live ?? 0) >= board.limit &&
    (board.shown_live ?? 0) < board.total;

  if (compu) {
    // ADR-0033 (maqueta `compu-tarjetas/admin-en-vivo.html`): los filtros y
    // «Actualizar» en el encabezado, la hora de la última carga en la bajada y
    // los turnos en la grilla de 3.
    return (
      <div className="admin-grilla admin-grilla-alta">
        {encabezado}
        <AdminCola>
          {filtros}
          {actualizar}
        </AdminCola>
        <AdminBajadaExtra>{board ? ` · Actualizado ${formatShiftTime(board.generated_at)} · cada 30 s` : " · Cargando…"}</AdminBajadaExtra>
        {error && (
          <div className="admin-c12">
            <ErrorBanner message={error} onRetry={() => void load()} />
          </div>
        )}
        {topeVivo && board && (
          <p role="status" className="admin-c12 rounded-[14px] bg-warning-tint px-4 py-3 text-sm font-medium text-warning-text">
            Mostrando {board.shown_live} de {plural(board.total, "turno", "turnos")} en vivo: faltan los más viejos.
            Los totales de arriba cuentan todos.
          </p>
        )}
        {!board ? (
          !error && (
            <div className="admin-c12">
              <CardSkeletons count={3} />
            </div>
          )
        ) : board.shifts.length === 0 ? (
          <TarjetaAdmin className="admin-c12">
            <EmptyState
              icon={<CheckCircleIcon size={26} />}
              title={EMPTY_TEXT[filtroVisible].title}
              queHacer={EMPTY_TEXT[filtroVisible].subtitle}
            />
          </TarjetaAdmin>
        ) : (
          <ul className="admin-lista-3" aria-label="Turnos sin cubrir">
            {board.shifts.map((shift) => (
              <li key={shift.id}>
                <LiveShiftCard
                  compu
                  shift={shift}
                  showAbsence={filter === "ausencias" && Boolean(shift.no_show_at)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div>
      {encabezado}

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {filtros}
        {/* `flex-wrap`: con la letra grande, «Actualizar» baja de renglón en vez de salirse. */}
        <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
          <p className="min-w-0 text-xs text-ink-soft" aria-live="polite">
            {board ? `Actualizado ${formatShiftTime(board.generated_at)} · cada 30 s` : "Cargando…"}
          </p>
          {actualizar}
        </div>
      </div>

      {error && (
        <div className="mt-4">
          <ErrorBanner message={error} onRetry={() => void load()} />
        </div>
      )}

      {board && filter !== "ausencias" && board.limit != null && board.limit > 0 && (board.shown_live ?? 0) >= board.limit && (board.shown_live ?? 0) < board.total && (
        <p
          role="status"
          className="mt-4 rounded-[14px] bg-warning-tint px-4 py-3 text-sm font-medium text-warning-text"
        >
          Mostrando {board.shown_live} de {plural(board.total, "turno", "turnos")} en vivo: faltan los más viejos.
          Los totales de arriba cuentan todos.
        </p>
      )}

      <div className="mt-4">
        {!board ? (
          !error && <CardSkeletons count={3} />
        ) : board.shifts.length === 0 ? (
          <EmptyState
            icon={<CheckCircleIcon size={26} />}
            title={EMPTY_TEXT[filtroVisible].title}
            queHacer={EMPTY_TEXT[filtroVisible].subtitle}
          />
        ) : (
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-[repeat(auto-fill,minmax(360px,1fr))]" aria-label="Turnos sin cubrir">
            {board.shifts.map((shift) => (
              <li key={shift.id} className="min-w-0">
                <LiveShiftCard
                  shift={shift}
                  showAbsence={filter === "ausencias" && Boolean(shift.no_show_at)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
