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
import { formatShiftDayLong, formatShiftTime, formatShiftWhen } from "@/lib/datetime";
import { SKILL_LABELS } from "@/lib/types";
import type { AvailablePerson, LiveShift, LiveShiftsBoard } from "@/lib/types";
import {
  Button,
  CardSkeletons,
  EmptyState,
  ErrorBanner,
  SegmentedControl,
  TirarParaActualizar,
} from "@/components/ui";
import { ArrowRightIcon, CheckCircleIcon, ClockIcon, RefreshIcon } from "@/components/icons";
import { AdminHeading } from "@/components/admin/AdminStats";
import BloqueAdmin, { Etiqueta, REDONDO, TarjetaPapel } from "@/components/admin/BloqueAdmin";
import { AdminBajadaExtra, AdminCola } from "@/components/admin/PantallaAdmin";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { useEsCompu } from "@/lib/use-es-compu";
import { LIVE_REFRESH_MS, PROMISE_MINUTES, TOPE_DISPONIBLES, conTope } from "@/components/admin/live";
import {
  CercaDelTurno,
  HojaCercanas,
  ListaDisponibles,
  SelectorDeVista,
  cercanas,
} from "@/components/admin/Disponibles";
import type { Vista } from "@/components/admin/Disponibles";
import MinutosSinCubrir from "@/components/admin/MinutosSinCubrir";
import { CuadroDeOficio } from "@/components/admin/PiezasPersonas";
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

function vistaFromUrl(): Vista {
  if (typeof window === "undefined") return "turnos";
  return new URLSearchParams(window.location.search).get("vista") === "personas" ? "personas" : "turnos";
}

type TurnoProps = {
  shift: LiveShift;
  showAbsence: boolean;
  /** El que más espera, al entrar: sus minutos suben desde cero. */
  apura: boolean;
  disponibles: AvailablePerson[] | undefined;
  onVerCerca: (id: string) => void;
};

/** Celular y tablet: la tarjeta de papel (propuesta elegida por Julieta, 2026-12-27). Mismos datos que la de la compu. */
function TurnoEnVivo({ shift, showAbsence, apura, disponibles, onVerCerca }: TurnoProps) {
  const cerca = cercanas(shift, disponibles);
  const assigned = shift.status === "asignado";
  const late = !assigned && shift.minutes_open > PROMISE_MINUTES;
  const puesto = SKILL_LABELS[shift.position] ?? shift.position;
  // «Mozo/a · Barra»; si el nombre ya dice el puesto («Bartender para un casamiento»), una sola vez.
  const nombre =
    !shift.title || shift.title.toLowerCase().includes(puesto.replace(/\/a$/, "").toLowerCase())
      ? shift.title || puesto
      : `${puesto} · ${shift.title}`;
  const donde = [shift.company_name, shift.city].filter(Boolean).join(" · ");
  const adentro = (
    <>
      {/* Con la letra agrandada los minutos bajan: el nombre no se parte letra por letra. */}
      <div className="flex min-w-0 flex-wrap items-start gap-3">
        <CuadroDeOficio oficio={shift.position} />
        <div className="min-w-0 flex-[1_1_6.5rem]">
          <p className="break-words text-body font-bold leading-snug text-ink">{nombre}</p>
          <p className="break-words text-sm text-ink-soft">{donde}</p>
          <p className="text-sm text-ink-soft">{formatShiftWhen(shift.start_at, shift.end_at)}</p>
        </div>
        <div className="ml-auto shrink-0 text-right">
          <p className={`text-xl font-black tabular-nums ${showAbsence || late ? "text-danger-text" : "text-ink"}`}>
            {showAbsence ? formatShiftTime(shift.no_show_at as string) : <MinutosSinCubrir minutos={shift.minutes_open} cuenta={apura && !assigned} />}
          </p>
          <p className="text-xs font-medium text-ink-soft">{showAbsence ? "ausencia" : assigned ? "publicado" : "sin cubrir"}</p>
        </div>
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {shift.urgent && <Etiqueta punto>Urgente</Etiqueta>}
          {/* A cuánta gente cerca se le avisó (ADR-0054). Sin el dato, nada. */}
          {sinGenteCerca(shift) ? (
            <Etiqueta punto>Sin gente cerca</Etiqueta>
          ) : (
            shift.notified_count != null && (
              <Etiqueta>{plural(shift.notified_count, "persona avisada", "personas avisadas")}</Etiqueta>
            )
          )}
          {assigned && <Etiqueta>Asignado, falta que confirme</Etiqueta>}
          <Etiqueta>{plural(shift.applications, "postulación", "postulaciones")}</Etiqueta>
        </div>
        {shift.company_user_id && (
          <span className={REDONDO}>
            <ArrowRightIcon size={20} aria-hidden="true" />
            <span className="sr-only">Ver ficha del comercio</span>
          </span>
        )}
      </div>
    </>
  );
  // ADM-04 (2026-12-20): la tarjeta lleva a la ficha del comercio en Personas.
  return (
    <TarjetaPapel>
      {shift.company_user_id ? (
        <Link href={`/admin/personas/${shift.company_user_id}`} className="block rounded-[22px] p-4">
          {adentro}
        </Link>
      ) : (
        <div className="p-4">{adentro}</div>
      )}
      {/* Fuera del enlace: un botón no va adentro de otro que también se toca. */}
      {cerca && (
        <div className="px-4 pb-4">
          <CercaDelTurno lista={cerca} onVer={() => onVerCerca(shift.id)} />
        </div>
      )}
    </TarjetaPapel>
  );
}

function LiveShiftCard({ shift, showAbsence, apura, disponibles, onVerCerca }: TurnoProps) {
  const cerca = cercanas(shift, disponibles);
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
    <div className="tarjeta-compu">
    <Contenedor {...(href ? { href, className: "block" } : {})}>
      <div className="flex min-w-0 items-start gap-3">
        <CuadroDeOficio oficio={shift.position} />
        <div className="min-w-0 flex-1">
          <p className="break-words font-semibold text-ink">
            {shift.title || SKILL_LABELS[shift.position] || "Turno"}
          </p>
          <p className="mt-0.5 break-words text-sm text-ink-soft">{where}</p>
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
                <MinutosSinCubrir minutos={shift.minutes_open} cuenta={apura && !assigned} />
              </p>
              <p className="text-xs font-medium text-ink-soft">
                {assigned ? "publicado" : "sin cubrir"}
              </p>
            </>
          )}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {shift.urgent && <Etiqueta punto>Urgente</Etiqueta>}
        {/* A cuánta gente cerca se le avisó (ADR-0054). Sin el dato, nada. */}
        {sinGenteCerca(shift) ? (
          <Etiqueta punto>Sin gente cerca</Etiqueta>
        ) : (
          shift.notified_count != null && (
            <Etiqueta>{plural(shift.notified_count, "persona avisada", "personas avisadas")}</Etiqueta>
          )
        )}
        <Etiqueta>{assigned ? "Asignado, falta que confirme" : "Buscando"}</Etiqueta>
        <Etiqueta>{plural(shift.applications, "postulación", "postulaciones")}</Etiqueta>
      </div>
      {href && <p className="mt-3 text-sm font-semibold text-ink underline underline-offset-2">Ver ficha del comercio</p>}
    </Contenedor>
    {cerca && (
      <div className="mt-3">
        <CercaDelTurno lista={cerca} onVer={() => onVerCerca(shift.id)} />
      </div>
    )}
    </div>
  );
}

export default function AdminLiveShiftsPage() {
  const { token } = useAuth();
  const [filter, setFilter] = useState<Filter>("todos");
  const [board, setBoard] = useState<LiveShiftsBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Los minutos suben una sola vez, con la primera carga: ni al cambiar de
  // filtro ni al renovarse solo.
  const [recienEntra, setRecienEntra] = useState(true);
  const yaCargo = useRef(false);
  const filterRef = useRef<Filter>(filter);
  const [vistaElegida, setVista] = useState<Vista>("turnos");
  // Lo que no depende del filtro se guarda aparte: al cambiarlo el tablero se
  // vacía y el selector de vista no tiene que desaparecer.
  const [ahora, setAhora] = useState<{ total: number; disponibles?: AvailablePerson[] } | null>(null);
  // El turno cuya hoja «Disponibles cerca» está arriba.
  const [turnoCerca, setTurnoCerca] = useState<string | null>(null);

  useEffect(() => {
    setVista(vistaFromUrl());
    const fromUrl = filterFromUrl();
    filterRef.current = fromUrl;
    setFilter(fromUrl);
  }, []);

  const load = useCallback(async () => {
    if (!token) return;
    const requested = filterRef.current;
    if (yaCargo.current) setRecienEntra(false);
    setRefreshing(true);
    try {
      const data = await api.get<LiveShiftsBoard>(`/admin/live-shifts${QUERY[requested]}`, token);
      // Si el filtro cambió mientras viajaba la respuesta, se descarta.
      if (filterRef.current === requested) {
        yaCargo.current = true;
        setBoard(data);
        setAhora({ total: data.total, disponibles: data.available_now });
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
  const cambiarVista = (next: Vista) => {
    setVista(next);
    const url =
      next === "personas"
        ? "?vista=personas"
        : filterRef.current === "todos"
          ? window.location.pathname
          : `?filtro=${filterRef.current}`;
    window.history.replaceState(null, "", url);
  };

  const counts = board ?? { total: 0, urgent: 0, nobody_near: 0, no_shows: 0 };
  // Un servidor que todavía no conoce este filtro lo ignora y contesta todos: no
  // se ofrece, y si se llegó por un enlace, lo que se ve es «Todos».
  const conSinGente = counts.nobody_near !== undefined;
  const filtroVisible: Filter = filter === "sin-gente" && !conSinGente ? "todos" : filter;

  // Un servidor anterior no manda quién está disponible: no se ofrece la vista.
  const disponibles = ahora?.disponibles;
  const vista: Vista = disponibles ? vistaElegida : "turnos";
  const personas = vista === "personas";
  const abierto = board?.shifts.find((s) => s.id === turnoCerca) ?? null;
  // El turno salió de la lista (se cubrió o se canceló): la hoja se cierra y no
  // vuelve a subir sola si reaparece.
  useEffect(() => {
    if (board && turnoCerca && !abierto) setTurnoCerca(null);
  }, [board, turnoCerca, abierto]);
  const selector = disponibles && (
    <SelectorDeVista vista={vista} onElegir={cambiarVista} turnos={ahora?.total} disponibles={disponibles.length} />
  );
  const hoja = (
    <HojaCercanas turno={abierto} lista={abierto ? (cercanas(abierto, disponibles) ?? []) : []} onClose={() => setTurnoCerca(null)} />
  );

  const compu = useEsCompu();
  const encabezado = (
    <AdminHeading
      title="Turnos en vivo"
      subtitle="Lo publicado sin nadie confirmado, lo más urgente primero."
    />
  );
  const opciones = [
    { value: "todos" as const, label: "Todos", count: board?.total },
    { value: "urgentes" as const, label: "Urgentes", count: board?.urgent },
    ...(conSinGente
      ? [{ value: "sin-gente" as const, label: compu ? "Sin gente cerca" : "Sin gente", nombre: "Sin gente cerca", count: board?.nobody_near }]
      : []),
    { value: "ausencias" as const, label: "Ausencias", count: board ? (board.no_shows ?? 0) : undefined },
  ];
  const filtros = (
    <SegmentedControl<Filter>
      variante={compu ? "segmentado" : "negro"}
      value={filtroVisible}
      onChange={changeFilter}
      options={
        // En la compu la cuenta va en el nombre, como siempre.
        compu ? opciones.map((o) => ({ value: o.value, label: o.count === undefined ? o.label : `${o.label} (${o.count})` })) : opciones
      }
    />
  );
  const actualizar = (
    <Button variant="surface" size="sm" onClick={() => void load()} disabled={refreshing}>
      Actualizar
    </Button>
  );
  // El tope del servidor corta la lista ya filtrada: se compara con el total de ese filtro.
  const totalVisible =
    filtroVisible === "urgentes" ? counts.urgent : filtroVisible === "sin-gente" ? (counts.nobody_near ?? 0) : counts.total;
  const mostrados = board?.shown_live ?? 0;
  const topeVivo =
    filter !== "ausencias" && !!board?.limit && mostrados >= board.limit && mostrados < totalVisible
      ? `Mostrando ${mostrados} de ${plural(totalVisible, "turno", "turnos")} en vivo: faltan los más viejos. Los totales de arriba cuentan todos.`
      : null;

  if (compu) {
    // ADR-0033 (maqueta `compu-tarjetas/admin-en-vivo.html`): los filtros y
    // «Actualizar» en el encabezado, la hora de la última carga en la bajada y
    // los turnos en la grilla de 3.
    return (
      <div className="admin-grilla admin-grilla-alta">
        {encabezado}
        <AdminCola>
          {!personas && filtros}
          {actualizar}
        </AdminCola>
        <AdminBajadaExtra>{board ? ` · Actualizado ${formatShiftTime(board.generated_at)} · cada 30 s` : " · Cargando…"}</AdminBajadaExtra>
        {selector && <div className="admin-c12 max-w-[30rem]">{selector}</div>}
        {error && (
          <div className="admin-c12">
            <ErrorBanner message={error} onRetry={() => void load()} />
          </div>
        )}
        {!personas && topeVivo && (
          <p role="status" className="admin-c12 rounded-[14px] bg-warning-tint px-4 py-3 text-sm font-medium text-warning-text">
            {topeVivo}
          </p>
        )}
        {personas && disponibles ? (
          <div className="admin-c12">
            <ListaDisponibles personas={disponibles} compu />
          </div>
        ) : !board ? (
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
            {board.shifts.map((shift, i) => (
              <li key={shift.id}>
                <LiveShiftCard
                  shift={shift}
                  showAbsence={filter === "ausencias" && Boolean(shift.no_show_at)}
                  apura={recienEntra && i === 0}
                  disponibles={disponibles}
                  onVerCerca={setTurnoCerca}
                />
              </li>
            ))}
          </ul>
        )}
        {hoja}
      </div>
    );
  }

  const urgentes = board?.urgent ?? 0;
  return (
    <TirarParaActualizar alActualizar={load}>
      {encabezado}

      {selector}

      <BloqueAdmin
        titulo="En vivo"
        bajada={board ? `${formatShiftDayLong(board.generated_at).replace(/^./, (c) => c.toUpperCase())}, ${formatShiftTime(board.generated_at)}.` : "Cargando…"}
        cifras={
          personas && disponibles
            ? [
                { valor: conTope(disponibles.length, TOPE_DISPONIBLES), rotulo: disponibles.length === 1 ? "Disponible" : "Disponibles" },
                {
                  // Con la lista cortada, las verificadas que se ven son un piso.
                  valor: `${disponibles.filter((p) => p.identity_verified).length}${disponibles.length >= TOPE_DISPONIBLES ? "+" : ""}`,
                  rotulo: "Con identidad",
                },
              ]
            : [
                { valor: board ? counts.total : null, rotulo: "Sin cubrir" },
                { valor: board ? urgentes : null, rotulo: urgentes === 1 ? "Urgente" : "Urgentes" },
              ]
        }
      >
        {!personas && filtros}
      </BloqueAdmin>

      <div className="mt-3 flex items-center justify-between gap-3 px-1">
        <p className="min-w-0 text-sm text-ink-soft">
          Se actualiza solo cada {LIVE_REFRESH_MS / 1000} segundos
          {/* Quien no ve la hora del bloque escucha cuándo se renovó. */}
          <span className="sr-only" aria-live="polite">
            {board ? `. Actualizado ${formatShiftTime(board.generated_at)}` : ""}
          </span>
        </p>
        <button type="button" aria-label="Actualizar" onClick={() => void load()} disabled={refreshing} className={REDONDO}>
          <RefreshIcon size={20} className={refreshing ? "motion-safe:animate-spin" : ""} aria-hidden="true" />
        </button>
      </div>

      {error && (
        <div className="mt-4">
          <ErrorBanner message={error} onRetry={() => void load()} />
        </div>
      )}

      {!personas && topeVivo && (
        <p
          role="status"
          className="mt-4 rounded-[14px] bg-warning-tint px-4 py-3 text-sm font-medium text-warning-text"
        >
          {topeVivo}
        </p>
      )}

      <div className="mt-4">
        {personas && disponibles ? (
          <ListaDisponibles personas={disponibles} compu={false} />
        ) : !board ? (
          !error && <CardSkeletons count={3} />
        ) : board.shifts.length === 0 ? (
          <EmptyState
            icon={<CheckCircleIcon size={26} />}
            title={EMPTY_TEXT[filtroVisible].title}
            queHacer={EMPTY_TEXT[filtroVisible].subtitle}
          />
        ) : (
          <ul className="grid grid-cols-1 gap-3" aria-label="Turnos sin cubrir">
            {board.shifts.map((shift, i) => (
              <li key={shift.id} className="min-w-0">
                <TurnoEnVivo
                  shift={shift}
                  showAbsence={filter === "ausencias" && Boolean(shift.no_show_at)}
                  apura={recienEntra && i === 0}
                  disponibles={disponibles}
                  onVerCerca={setTurnoCerca}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      {hoja}
    </TirarParaActualizar>
  );
}
