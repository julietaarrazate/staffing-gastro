"use client";

// "Personas": responde "¿quién es esta persona?". Buscador por nombre o
// email y filtros por rol, estado, email confirmado y cuentas de prueba (paso
// 2 del panel por secciones, 2026-10-20; «De prueba», ADR-0049). «Inactivos» (14 o 30 días, 2026-12-19) se combina con
// el resto: cuentas de más de esa antigüedad sin postularse ni tener un turno
// asignado (trabajadores) o sin publicar un turno (comercios). Cada fila abre
// la ficha (`/admin/personas/[id]`), donde viven las acciones de moderación.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import { SKILL_LABELS } from "@/lib/types";
import type { AdminUser, PlatformStats, WorkerSkill } from "@/lib/types";
import { BloqueNegro, Button, CardSkeletons, EmptyState, ErrorBanner, SegmentedControl } from "@/components/ui";
import { ChevronRightIcon, SearchIcon, UsersIcon } from "@/components/icons";
import { AdminHeading } from "@/components/admin/AdminStats";
import BloqueAdmin, { BUSCADOR, Filtro, TarjetaPapel } from "@/components/admin/BloqueAdmin";
import {
  BarraPorSector,
  CifrasDePersonas,
  CON_AIRE,
  CuadroDePersona,
  Hoy,
  IconoDeRol,
  Pastilla,
  Punto,
  RotuloDeGrupo,
} from "@/components/admin/PiezasPersonas";
import {
  CATEGORY_LABELS,
  INACTIVE_DAYS,
  ROLE_LABELS,
  STATUS_LABELS,
  emailBadge,
  haceCuanto,
  textoActividad,
} from "@/components/admin/people";
import type { InactiveDays } from "@/components/admin/people";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { useEsCompu } from "@/lib/use-es-compu";

const PAGE_SIZE = 50;

type Filter = "todos" | "worker" | "employer" | "admin" | "suspended" | "unverified" | "prueba";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "worker", label: "Trabajadores" },
  { value: "employer", label: "Comercios" },
  { value: "admin", label: "Admins" },
  { value: "unverified", label: "Email sin confirmar" },
  { value: "suspended", label: "Suspendidos" },
  // Cuentas de prueba (ADR-0049): las marca la admin desde la ficha.
  { value: "prueba", label: "De prueba" },
];

/** Los que van en el selector del bloque (celular y tablet); el resto, abajo. */
const ROLES: { value: Filter; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "worker", label: "Trabajan" },
  { value: "employer", label: "Comercios" },
  { value: "admin", label: "Admins" },
];

/** «Bartender · San Telmo»: qué hace (o qué local es) y dónde. Lo que no vino
 * (un servidor anterior, una admin) no se escribe. */
function queHaceYDonde(u: AdminUser): string {
  let que: string | null | undefined;
  if (u.role === "worker") {
    que = u.main_skill === null ? "Sin oficio" : u.main_skill && (SKILL_LABELS[u.main_skill as WorkerSkill] ?? u.main_skill);
  } else if (u.role === "employer") {
    que = u.company_name || (u.company_category ? (CATEGORY_LABELS[u.company_category] ?? u.company_category) : null);
  }
  return [que, u.zone].filter(Boolean).join(" · ");
}

/** Cuándo estuvo por última vez. `undefined` = el dato no vino: no se dice nada. */
function Actividad({ u }: { u: AdminUser }) {
  if (u.last_activity_at === undefined || u.role === "admin" || u.status === "deleted") return null;
  const cuando = u.last_activity_at ? haceCuanto(u.last_activity_at) : textoActividad(u);
  return (
    <span className="whitespace-nowrap text-xs font-semibold text-ink-soft">{cuando === "Hoy" ? <Hoy /> : cuando}</span>
  );
}

function buildQuery(search: string, filter: Filter, inactive: InactiveDays | null, offset: number): string {
  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
  if (search.trim()) params.set("q", search.trim());
  if (filter === "worker" || filter === "employer" || filter === "admin") params.set("role", filter);
  if (filter === "suspended") params.set("status", "suspended");
  if (filter === "unverified") params.set("verified", "false");
  if (filter === "prueba") params.set("test_account", "true");
  if (inactive !== null) params.set("inactive_days", String(inactive));
  return `/admin/users?${params}`;
}

export default function AdminPeoplePage() {
  const { token } = useAuth();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [filter, setFilter] = useState<Filter>("todos");
  // «Inactivos»: apagado, o el lapso en días. Se combina con el filtro de arriba.
  const [inactive, setInactive] = useState<InactiveDays | null>(null);
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Descarta respuestas viejas si el texto cambió mientras viajaban.
  const requestId = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Cuántos hay de cada lado, para el bloque. Si no carga, el bloque dice «—».
  useEffect(() => {
    if (!token) return;
    let vigente = true;
    api
      .get<PlatformStats>("/admin/stats", token)
      .then((d) => vigente && setStats(d))
      .catch(() => {});
    return () => {
      vigente = false;
    };
  }, [token]);

  const load = useCallback(() => {
    if (!token) return;
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    api
      .get<AdminUser[]>(buildQuery(debounced, filter, inactive, 0), token)
      .then((data) => {
        if (id !== requestId.current) return;
        setUsers(data);
        setHasMore(data.length === PAGE_SIZE);
      })
      .catch((err) => {
        if (id === requestId.current) setError(getErrorMessage(err, "No se pudo buscar"));
      })
      .finally(() => {
        if (id === requestId.current) setLoading(false);
      });
  }, [token, debounced, filter, inactive]);

  useEffect(() => {
    load();
  }, [load]);

  const loadMore = async () => {
    if (!token) return;
    setLoadingMore(true);
    try {
      const data = await api.get<AdminUser[]>(buildQuery(debounced, filter, inactive, users.length), token);
      setUsers((current) => [...current, ...data]);
      setHasMore(data.length === PAGE_SIZE);
    } catch (err) {
      setError(getErrorMessage(err, "No se pudieron traer más"));
    } finally {
      setLoadingMore(false);
    }
  };

  // ADR-0033 (maqueta `compu-tarjetas/admin-personas.html`): el buscador y los
  // filtros en una tarjeta y las personas en otra, en dos columnas.
  const compu = useEsCompu();
  const encabezado = (
    <AdminHeading
      title="Personas"
      subtitle="Buscá a alguien por nombre, email o nombre del local y abrí su ficha."
    />
  );
  const campo = (
    <input
      type="search"
      value={search}
      onChange={(e) => setSearch(e.target.value)}
      placeholder="Nombre, email o local"
      aria-label="Buscar por nombre, email o nombre del local"
      maxLength={100}
      data-foco-contenedor
      className={compu ? "w-full bg-transparent text-sm text-ink placeholder:text-ink-soft" : undefined}
    />
  );
  // Los filtros de estado dicen de qué color es cada uno y cuántos hay.
  const rotulo = (f: { value: Filter; label: string }) => {
    const tono = f.value === "unverified" ? "ambar" : f.value === "suspended" ? "rojo" : null;
    if (!tono) return f.label;
    const cuantos = f.value === "unverified" ? stats?.needs_attention_count : stats?.suspended;
    return (
      <span className="inline-flex items-center gap-[7px]">
        <Punto tono={tono} />
        {f.label}
        {!!cuantos && <b className="font-black tabular-nums">{" "}{cuantos}</b>}
      </span>
    );
  };
  const chips = (
    <div
      className="mt-4 flex flex-wrap gap-2"
      role="group"
      aria-label="Filtrar"
    >
      {FILTERS.map((f) => (
        <button
          key={f.value}
          type="button"
          onClick={() => setFilter(f.value)}
          aria-pressed={filter === f.value}
          className={`chip-suave chip-filtro${filter === f.value ? " chip-elegido" : ""}`}
        >
          {rotulo(f)}
        </button>
      ))}
      <button
        type="button"
        onClick={() => setInactive((actual) => (actual === null ? 14 : null))}
        aria-pressed={inactive !== null}
        className={`chip-suave chip-filtro${inactive !== null ? " chip-elegido" : ""}`}
      >
        Inactivos
      </button>
    </div>
  );
  // Con «Inactivos» prendido, el lapso: 14 o 30 días.
  const lapso = inactive !== null && (
    <div className="mt-3" data-testid="inactivos-lapso">
      <SegmentedControl<string>
        className="sm:w-72"
        variante={compu ? "segmentado" : "raya"}
        value={String(inactive)}
        onChange={(v) => setInactive(Number(v) as InactiveDays)}
        options={INACTIVE_DAYS.map((d) => ({ value: String(d), label: `${d} días` }))}
      />
      <p className="mt-2 text-xs text-ink-soft">
        Cuentas de más de {inactive} días. Trabajador: sin postularse ni turnos asignados (pasados o por
        venir) en ese lapso. Comercio: sin publicar turnos en ese lapso.
      </p>
    </div>
  );
  const vacio = (
    <EmptyState
      icon={<UsersIcon size={28} />}
      title={inactive !== null ? "No hay cuentas inactivas con ese criterio" : "No hay nadie con ese criterio"}
      queHacer={
        inactive !== null
          ? `Nadie lleva más de ${inactive} días sin actividad con estos filtros.`
          : "Probá con otro nombre, otro email u otro filtro."
      }
    />
  );
  const fila = (u: AdminUser) => {
    // A una cuenta eliminada no le falta confirmar nada: la dirección que le
    // queda no es de nadie.
    const marcaEmail = u.status === "deleted" ? null : emailBadge(u.role, u.is_verified);
    const linea = queHaceYDonde(u);
    const actividad = inactive === null ? <Actividad u={u} /> : null;
    return (
    <li key={u.id}>
      <Link
        href={`/admin/personas/${u.id}`}
        className={`admin-fila-link flex items-center gap-3 py-3 ${compu ? "" : "flex-wrap gap-y-1 px-4"}`}
      >
        <CuadroDePersona user={u} />
        {/* En el celular, cuando no entra al lado, la actividad baja: el nombre no se parte. */}
        <div className={`min-w-0 ${compu ? "flex-1" : "flex-[1_1_7.5rem]"}`}>
          <p className="font-semibold text-ink">
            <span className="min-w-0 break-words">{u.full_name}</span>
          </p>
          {linea && <p className="break-words text-caption font-semibold text-ink">{linea}</p>}
          <p className="break-all text-xs text-ink-soft">{u.email}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            {/* Sólo lo que falta: confirmado es lo normal. */}
            {marcaEmail && !u.is_verified && (
              <Pastilla tono="ambar">
                <span className="sr-only">Email: </span>Sin confirmar
              </Pastilla>
            )}
            {u.status !== "active" && (
              <Pastilla tono={u.status === "suspended" ? "rojo" : "gris"}>{STATUS_LABELS[u.status] ?? u.status}</Pastilla>
            )}
            {u.is_test_account && <Pastilla tono="gris">De prueba</Pastilla>}
            {inactive !== null && (
              <span className="text-xs font-medium text-ink-soft" data-testid="actividad-fila">
                {textoActividad(u)}
              </span>
            )}
          </p>
        </div>
        {compu ? (
          <div className="flex shrink-0 items-center gap-4">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-ink-soft">
              <IconoDeRol role={u.role} />
              {ROLE_LABELS[u.role] ?? u.role}
            </span>
            <span className="flex min-w-[6.5rem] justify-end">{actividad}</span>
          </div>
        ) : (
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {/* El cuadradito ya lo muestra; acá se dice para quien no lo ve. */}
            <span className="sr-only">{ROLE_LABELS[u.role] ?? u.role}</span>
            {actividad}
            <ChevronRightIcon size={18} className="shrink-0 text-ink-soft" aria-hidden="true" />
          </div>
        )}
      </Link>
    </li>
    );
  };
  // Lo que hay que mirar, primero (el servidor ya manda la lista en ese orden).
  const paraMirar = users.filter((u) => u.needs_attention);
  const alDia = users.filter((u) => !u.needs_attention);
  const lista = (personas: AdminUser[]) => (
    <ul className={compu ? "filas-compu-2" : "divide-y divide-line"}>{personas.map(fila)}</ul>
  );
  const grupo = (id: string, nombre: string, personas: AdminUser[], hayMas: boolean) =>
    personas.length > 0 && (
      <section aria-labelledby={`${id}-nombre`}>
        <RotuloDeGrupo id={id} cuantos={`${personas.length}${hayMas ? "+" : ""}`} className={compu ? "pb-1 pt-3" : "px-4 pb-1 pt-4"}>
          <span id={`${id}-nombre`}>{nombre}</span>
        </RotuloDeGrupo>
        {lista(personas)}
      </section>
    );
  // Sin nadie para mirar no hay grupos: la lista de siempre.
  const listado =
    paraMirar.length === 0 ? (
      lista(users)
    ) : (
      <div className={compu ? undefined : "divide-y divide-line"}>
        {grupo("para-mirar", "Para mirar", paraMirar, hasMore && alDia.length === 0)}
        {grupo("al-dia", "Al día", alDia, hasMore)}
      </div>
    );
  const verMas = !loading && hasMore && (
    <div className="mt-4 flex justify-center">
      <Button variant="surface" size="sm" loading={loadingMore} onClick={loadMore}>
        Ver más
      </Button>
    </div>
  );

  if (compu) {
    return (
      <div className="admin-grilla admin-grilla-alta">
        {encabezado}
        <BloqueNegro className="admin-c12" data-testid="bloque-admin">
          <CifrasDePersonas stats={stats} />
        </BloqueNegro>
        <TarjetaAdmin className="admin-c12">
          <label className="campo foco-contenedor flex min-h-[48px] items-center gap-2 px-4">
            <SearchIcon size={16} className="shrink-0 text-ink-soft" />
            {campo}
          </label>
          {chips}
          {lapso}
        </TarjetaAdmin>
        {error && (
          <div className="admin-c12">
            <ErrorBanner message={error} onRetry={load} />
          </div>
        )}
        {loading && (
          <div className="admin-c12">
            <CardSkeletons />
          </div>
        )}
        {!loading && !error && users.length === 0 && <TarjetaAdmin className="admin-c12">{vacio}</TarjetaAdmin>}
        {!loading && users.length > 0 && (
          <TarjetaAdmin className="admin-c12">
            {listado}
            {verMas}
          </TarjetaAdmin>
        )}
      </div>
    );
  }

  return (
    <div>
      {encabezado}

      <BloqueAdmin
        titulo="Personas"
        cifras={[
          { valor: stats?.workers ?? null, rotulo: "Trabajan" },
          { valor: stats?.employers ?? null, rotulo: stats?.employers === 1 ? "Comercio" : "Comercios" },
        ]}
      >
        <BarraPorSector stats={stats} className={CON_AIRE} />
        <label className={`foco-contenedor ${BUSCADOR}`}>
          <SearchIcon size={18} className="shrink-0" aria-hidden="true" />
          {campo}
        </label>
        <SegmentedControl<Filter> variante="negro" value={filter} onChange={setFilter} options={ROLES} />
      </BloqueAdmin>

      <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 py-1" role="group" aria-label="Filtrar">
        {FILTERS.filter((f) => !ROLES.some((r) => r.value === f.value)).map((f) => (
          <Filtro key={f.value} puesto={filter === f.value} onCambiar={() => setFilter(filter === f.value ? "todos" : f.value)}>
            {rotulo(f)}
          </Filtro>
        ))}
        <Filtro puesto={inactive !== null} onCambiar={() => setInactive((actual) => (actual === null ? 14 : null))}>
          Inactivos
        </Filtro>
      </div>

      {lapso}

      {error && (
        <div className="mt-4">
          <ErrorBanner message={error} onRetry={load} />
        </div>
      )}

      {loading && (
        <div className="mt-3">
          <CardSkeletons />
        </div>
      )}

      {!loading && !error && users.length === 0 && <div className="mt-3">{vacio}</div>}

      {!loading && users.length > 0 && (
        <TarjetaPapel className="mt-3 overflow-hidden">
          {listado}
        </TarjetaPapel>
      )}

      {verMas}
    </div>
  );
}
