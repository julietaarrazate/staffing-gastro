"use client";

// Comercios a captar para la beta (pedido de Julieta, 2026-10-20; ADR-0019).
// La lista sale de OpenStreetMap por barrio, no de scrapear Google Maps; cada
// comercio lleva su estado y notas de seguimiento. Sólo admin. Desde el
// ADR-0029 se importa de una copia semanal por barrio que baja el backend.

import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import { AdminHeading } from "@/components/admin/AdminStats";
import EncuestaPanel from "@/components/admin/EncuestaPanel";
import ComerciosImprimir from "@/components/admin/ComerciosImprimir";
import type { Lead, LeadImportResult, LeadStatus, LeadSummary } from "@/lib/types";
import {
  LEAD_KIND_LABELS,
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
  SNAPSHOT_PENDING_CODE,
  instagramHref,
  leadsToCsv,
  mapsHref,
  osmHref,
  priorityLabel,
  snapshotLabel,
  websiteHref,
} from "@/lib/leads";
import {
  Badge,
  Button,
  CardSkeletons,
  EmptyState,
  ErrorBanner,
  SegmentedControl,
  useToast,
} from "@/components/ui";
import {
  BuildingIcon,
  DownloadIcon,
  MapPinIcon,
  PrinterIcon,
} from "@/components/icons";
import { plural } from "@/lib/format";
import { downloadCsv } from "@/lib/csv";
import { AdminCola } from "@/components/admin/PantallaAdmin";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { useEsCompu } from "@/lib/use-es-compu";

type Filter = LeadStatus | "todos";

const SELECT_CLASS =
  "campo min-h-[44px] px-3.5 text-sm font-medium text-ink";

type Seccion = "comercios" | "encuesta";

export default function AdminLeadsPage() {
  // «Crecimiento» tiene dos secciones: la lista de comercios a captar y los
  // resultados de la encuesta para locales (ADR-0024).
  const [seccion, setSeccion] = useState<Seccion>("comercios");
  // ADR-0033 (maquetas `compu-tarjetas/admin-leads*.html`): desde `lg` las
  // pestañas Comercios / Encuesta van en el encabezado.
  const compu = useEsCompu();
  const pestanas = (
    <SegmentedControl
      className={compu ? "" : "mt-4 max-w-sm"}
      variante={compu ? "segmentado" : "raya"}
      value={seccion}
      onChange={setSeccion}
      options={[
        { value: "comercios", label: "Comercios" },
        { value: "encuesta", label: "Encuesta" },
      ]}
    />
  );
  return (
    <div>
      <div className="print:hidden">
        <AdminHeading
          title={seccion === "comercios" ? "Comercios a captar" : "Encuesta para locales"}
          subtitle={
            seccion === "comercios"
              ? "Bares, restaurantes y cafés del barrio, para salir a sumarlos a la beta."
              : "Cómo usan personal eventual los locales y quiénes quieren la beta."
          }
        />
        {compu ? <AdminCola>{pestanas}</AdminCola> : pestanas}
      </div>
      {seccion === "comercios" ? <ComerciosACaptar /> : <EncuestaPanel />}
    </div>
  );
}

function ComerciosACaptar() {
  // El control de acceso lo hace `app/admin/layout.tsx`.
  const { user, token } = useAuth();
  const toast = useToast();

  const [barrios, setBarrios] = useState<string[]>([]);
  const [barrio, setBarrio] = useState("Palermo");
  const [filter, setFilter] = useState<Filter>("todos");
  const [leads, setLeads] = useState<Lead[]>([]);
  const [summary, setSummary] = useState<LeadSummary | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = user?.role === "admin";

  const load = useCallback(() => {
    if (!token || !isAdmin) return;
    setListLoading(true);
    const query = new URLSearchParams({ barrio });
    if (filter !== "todos") query.set("status", filter);
    Promise.all([
      api.get<Lead[]>(`/admin/leads?${query}`, token),
      api.get<LeadSummary>(`/admin/leads/summary?barrio=${encodeURIComponent(barrio)}`, token),
    ])
      .then(([list, counts]) => {
        setLeads(list);
        setSummary(counts);
        setError(null);
      })
      .catch((err) => setError(getErrorMessage(err, "No se pudo cargar la lista")))
      .finally(() => setListLoading(false));
  }, [token, isAdmin, barrio, filter]);

  useEffect(() => {
    if (!token || !isAdmin) return;
    api
      .get<string[]>("/admin/leads/barrios", token)
      .then(setBarrios)
      .catch(() => setBarrios(["Palermo"]));
  }, [token, isAdmin]);

  useEffect(() => {
    load();
  }, [load]);

  const importBarrio = async () => {
    if (!token) return;
    setImporting(true);
    try {
      // Lee la copia semanal del barrio (ADR-0029): no espera a OpenStreetMap.
      const result = await api.post<LeadImportResult>("/admin/leads/import", { barrio }, token);
      toast(
        result.found === 0
          ? `OpenStreetMap no devolvió comercios para ${result.barrio}`
          : `${plural(result.found, "comercio", "comercios")}: ${plural(result.created, "nuevo", "nuevos")}, ${plural(result.updated, "actualizado", "actualizados")}`,
        result.found === 0 ? "info" : "success"
      );
      load();
    } catch (err) {
      // Sin copia todavía no es un error: el backend la pidió y llega sola.
      const pending = err instanceof ApiError && err.code === SNAPSHOT_PENDING_CODE;
      toast(getErrorMessage(err, "No se pudo importar el barrio"), pending ? "info" : "error");
    } finally {
      setImporting(false);
    }
  };

  const patchLead = async (lead: Lead, body: { status?: LeadStatus; notes?: string }) => {
    if (!token) return;
    try {
      const updated = await api.patch<Lead>(`/admin/leads/${lead.id}`, body, token);
      setLeads((current) =>
        filter !== "todos" && updated.status !== filter
          ? current.filter((l) => l.id !== updated.id)
          : current.map((l) => (l.id === updated.id ? updated : l))
      );
      if (body.status) {
        api
          .get<LeadSummary>(`/admin/leads/summary?barrio=${encodeURIComponent(barrio)}`, token)
          .then(setSummary)
          .catch(() => undefined);
      }
    } catch (err) {
      toast(getErrorMessage(err, "No se pudo guardar"), "error");
    }
  };

  const exportCsv = () =>
    downloadCsv(leadsToCsv(leads), `comercios-${barrio.toLowerCase().replace(/\s+/g, "-")}.csv`);

  const compu = useEsCompu();
  const barrioSelect = (
    <select
      aria-label="Barrio"
      value={barrio}
      onChange={(e) => setBarrio(e.target.value)}
      className={SELECT_CLASS}
    >
      {(barrios.length > 0 ? barrios : ["Palermo"]).map((b) => (
        <option key={b} value={b}>
          {b}
        </option>
      ))}
    </select>
  );
  const botones = (
    <>
      <Button size="sm" onClick={importBarrio} disabled={importing}>
        <MapPinIcon size={16} />
        {importing ? "Buscando comercios…" : "Traer comercios del barrio"}
      </Button>
      <Button size="sm" variant="surface" onClick={exportCsv} disabled={leads.length === 0}>
        <DownloadIcon size={16} /> CSV
      </Button>
      <Button size="sm" variant="surface" onClick={() => window.print()} disabled={leads.length === 0}>
        <PrinterIcon size={16} /> Imprimir
      </Button>
    </>
  );
  const estadoCopia = summary && (
    <p className={compu ? "admin-leads-copia" : "mt-2 text-sm text-ink-soft"} role="status">
      {snapshotLabel(summary.snapshots?.[barrio])}
    </p>
  );
  const chips = summary && summary.total > 0 && (
    <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
      <FilterChip active={filter === "todos"} onClick={() => setFilter("todos")} label={`Todos · ${summary.total}`} />
      {LEAD_STATUSES.map((s) => (
        <FilterChip
          key={s}
          active={filter === s}
          onClick={() => setFilter(s)}
          label={`${LEAD_STATUS_LABELS[s]} · ${summary.counts[s] ?? 0}`}
        />
      ))}
    </div>
  );
  const vacio = (
    <EmptyState
      icon={<BuildingIcon size={28} />}
      title={filter === "todos" ? `Todavía no hay comercios de ${barrio}` : "Ninguno en este estado"}
      subtitle={
        filter === "todos"
          ? "Tocá \"Traer comercios del barrio\" para armar la lista desde OpenStreetMap."
          : "Probá con otro estado o con \"Todos\"."
      }
    />
  );
  const credito = (
    <>
      Datos de comercios ©{" "}
      <a
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noopener noreferrer"
        className="underline"
      >
        colaboradores de OpenStreetMap
      </a>{" "}
      (ODbL). Usalos para contactar comercios, no para enviar publicidad masiva.
    </>
  );
  const imprimir = (
    <ComerciosImprimir
      leads={leads}
      barrio={barrio}
      filtro={filter === "todos" ? "Todos" : LEAD_STATUS_LABELS[filter]}
    />
  );

  if (compu) {
    // Una tarjeta de herramientas (el barrio, el único ámbar, CSV, Imprimir y la
    // fecha de la copia) con los filtros por estado debajo, y los comercios en la
    // grilla de 3.
    return (
      <>
        <div className="admin-grilla admin-grilla-alta print:hidden">
          <TarjetaAdmin className="admin-c12">
            <div className="admin-leads-barra">
              {barrioSelect}
              {botones}
              {estadoCopia}
            </div>
            {chips}
          </TarjetaAdmin>
          {error && (
            <div className="admin-c12">
              <ErrorBanner message={error} onRetry={load} />
            </div>
          )}
          {listLoading && (
            <div className="admin-c12">
              <CardSkeletons />
            </div>
          )}
          {!listLoading && !error && leads.length === 0 && <TarjetaAdmin className="admin-c12">{vacio}</TarjetaAdmin>}
          {!listLoading && !error && leads.length > 0 && (
            <ul className="admin-lista-3">
              {leads.map((lead) => (
                <LeadCard key={lead.id} lead={lead} onPatch={patchLead} compu />
              ))}
            </ul>
          )}
          <p className="admin-nota-compu">{credito}</p>
        </div>
        {imprimir}
      </>
    );
  }

  return (
    <>
      {/* Lo interactivo no sale en papel: al imprimir sólo queda la lista
          de `ComerciosImprimir`, la misma que está en pantalla. */}
      <div className="print:hidden">
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {barrioSelect}
          {botones}
        </div>
        {estadoCopia}

        {chips}

        {error && (
          <div className="mt-5">
            <ErrorBanner message={error} onRetry={load} />
          </div>
        )}
        {listLoading && (
          <div className="mt-5">
            <CardSkeletons />
          </div>
        )}

        {!listLoading && !error && leads.length === 0 && <div className="mt-5">{vacio}</div>}

        {!listLoading && !error && leads.length > 0 && (
          <ul className="mt-5 grid gap-3 md:grid-cols-2 lg:grid-cols-[repeat(auto-fill,minmax(360px,1fr))]">
            {leads.map((lead) => (
              <LeadCard key={lead.id} lead={lead} onPatch={patchLead} />
            ))}
          </ul>
        )}

        <p className="mt-8 text-xs text-ink-soft">{credito}</p>
      </div>
      {imprimir}
    </>
  );
}

function FilterChip({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`chip-suave chip-filtro${active ? " chip-elegido" : ""}`}
    >
      {label}
    </button>
  );
}

function LeadCard({
  lead,
  onPatch,
  compu = false,
}: {
  lead: Lead;
  onPatch: (lead: Lead, body: { status?: LeadStatus; notes?: string }) => Promise<void>;
  compu?: boolean;
}) {
  const [notes, setNotes] = useState(lead.notes);
  const web = websiteHref(lead.website);
  const instagram = instagramHref(lead.instagram);
  const priority = priorityLabel(lead.priority);

  useEffect(() => setNotes(lead.notes), [lead.notes]);

  return (
    <li className={compu ? "tarjeta-compu flex-col" : "tarjeta-suave min-w-0 p-4"}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{lead.name}</p>
          <p className="mt-0.5 text-sm text-ink-soft">
            {LEAD_KIND_LABELS[lead.kind]}
            {lead.address ? ` · ${lead.address}` : ""}
          </p>
        </div>
        <Badge tone={priority === "Alta" ? "secondary" : "neutral"} className="md:shrink-0 md:whitespace-nowrap">
          Prioridad {priority.toLowerCase()}
        </Badge>
      </div>

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">
        {lead.phone && (
          <a href={`tel:${lead.phone.replace(/[^\d+]/g, "")}`} className="font-medium text-ink underline">
            {lead.phone}
          </a>
        )}
        {lead.email && (
          <a href={`mailto:${lead.email}`} className="font-medium text-ink underline">
            Email
          </a>
        )}
        {web && (
          <a href={web} target="_blank" rel="noopener noreferrer" className="font-medium text-ink underline">
            Web
          </a>
        )}
        {instagram && (
          <a href={instagram} target="_blank" rel="noopener noreferrer" className="font-medium text-ink underline">
            Instagram
          </a>
        )}
        <a href={mapsHref(lead)} target="_blank" rel="noopener noreferrer" className="font-medium text-ink-soft underline">
          Ver en Maps
        </a>
        <a href={osmHref(lead.osm_ref)} target="_blank" rel="noopener noreferrer" className="font-medium text-ink-soft underline">
          OSM
        </a>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <select
          aria-label={`Estado de ${lead.name}`}
          value={lead.status}
          onChange={(e) => onPatch(lead, { status: e.target.value as LeadStatus })}
          className={SELECT_CLASS}
        >
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {LEAD_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>
      <textarea
        aria-label={`Notas de ${lead.name}`}
        value={notes}
        maxLength={2000}
        rows={2}
        placeholder="Notas: con quién hablaste, cuándo volver…"
        onChange={(e) => setNotes(e.target.value)}
        onBlur={() => {
          if (notes !== lead.notes) onPatch(lead, { notes });
        }}
        className="campo mt-2 w-full resize-y px-3 py-2 text-sm text-ink"
      />
    </li>
  );
}
