"use client";

// Comercios a captar para la beta (pedido de Julieta, 2026-10-20; ADR-0019).
// Cada comercio lleva su estado y notas de seguimiento. Sólo admin. Desde el
// 2026-12-20 la lista se arma a mano («Agregar comercio a mano»): el botón
// «Traer comercios del barrio» (copia de OpenStreetMap, ADR-0029) se sacó
// porque el refresco estaba apagado y siempre daba 409. El endpoint queda.

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import { AdminHeading } from "@/components/admin/AdminStats";
import BloqueAdmin, { Estados, Etiqueta, REDONDO, TARJETA_PAPEL } from "@/components/admin/BloqueAdmin";
import EncuestaPanel from "@/components/admin/EncuestaPanel";
import ComerciosImprimir from "@/components/admin/ComerciosImprimir";
import type { Lead, LeadKind, LeadStatus, LeadSummary } from "@/lib/types";
import {
  LEAD_KIND_LABELS,
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
  instagramHref,
  leadsToCsv,
  mapsHref,
  osmHref,
  priorityLabel,
  splitInstagramOWeb,
  websiteHref,
} from "@/lib/leads";
import {
  Badge,
  Button,
  CardSkeletons,
  CuadroPapel,
  EmptyState,
  ErrorBanner,
  SegmentedControl,
  TextField,
  useToast,
} from "@/components/ui";
import {
  BuildingIcon,
  DownloadIcon,
  GlobeIcon,
  MailIcon,
  MapPinIcon,
  PhoneIcon,
  PlusIcon,
  PrinterIcon,
  StoreIcon,
} from "@/components/icons";
import { IconoRed } from "@/components/landing/pase/iconos";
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
      variante={compu ? "segmentado" : "negro"}
      value={seccion}
      onChange={setSeccion}
      options={[
        { value: "comercios", label: "Comercios" },
        { value: "encuesta", label: "Encuesta" },
      ]}
    />
  );
  // Las cuentas de la lista: las trae la lista y las muestra el bloque de arriba.
  const [summary, setSummary] = useState<LeadSummary | null>(null);
  const cuantos = (estado: LeadStatus) => (summary ? (summary.counts[estado] ?? 0) : null);
  return (
    <div>
      <div className="print:hidden">
        <AdminHeading
          title={seccion === "comercios" ? "Comercios a captar" : "Encuesta para locales"}
          subtitle={
            seccion === "comercios"
              ? "Bares, restaurantes y cafés que querés sumar a la beta: cargalos y seguí cada contacto."
              : "Cómo usan personal eventual los locales y quiénes quieren la beta."
          }
        />
        {compu ? (
          <AdminCola>{pestanas}</AdminCola>
        ) : seccion === "comercios" ? (
          <BloqueAdmin
            titulo="Locales a sumar"
            bajada={
              summary ? (
                <>
                  De <strong>{summary.total}</strong> en la lista:
                </>
              ) : (
                "La lista de locales y en qué está cada uno."
              )
            }
            cifras={[
              { valor: cuantos("nuevo"), rotulo: "Sin contactar" },
              { valor: cuantos("contactado"), rotulo: cuantos("contactado") === 1 ? "Contactado" : "Contactados" },
              { valor: cuantos("interesado"), rotulo: cuantos("interesado") === 1 ? "Interesado" : "Interesados" },
            ]}
          >
            {pestanas}
          </BloqueAdmin>
        ) : (
          <BloqueAdmin titulo="Encuesta" bajada="Cómo usan personal eventual los locales y quiénes quieren la beta.">
            {pestanas}
          </BloqueAdmin>
        )}
      </div>
      {seccion === "comercios" ? <ComerciosACaptar summary={summary} setSummary={setSummary} /> : <EncuestaPanel />}
    </div>
  );
}

function ComerciosACaptar({
  summary,
  setSummary,
}: {
  summary: LeadSummary | null;
  setSummary: (s: LeadSummary) => void;
}) {
  // El control de acceso lo hace `app/admin/PanelAdmin.tsx`.
  const { user, token } = useAuth();
  const toast = useToast();

  const [filter, setFilter] = useState<Filter>("todos");
  const [leads, setLeads] = useState<Lead[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [agregando, setAgregando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = user?.role === "admin";

  const load = useCallback(() => {
    if (!token || !isAdmin) return;
    setListLoading(true);
    const query = new URLSearchParams();
    if (filter !== "todos") query.set("status", filter);
    Promise.all([
      api.get<Lead[]>(`/admin/leads?${query}`, token),
      api.get<LeadSummary>("/admin/leads/summary", token),
    ])
      .then(([list, counts]) => {
        setLeads(list);
        setSummary(counts);
        setError(null);
      })
      .catch((err) => setError(getErrorMessage(err, "No se pudo cargar la lista")))
      .finally(() => setListLoading(false));
  }, [token, isAdmin, filter, setSummary]);

  useEffect(() => {
    load();
  }, [load]);

  const crearLead = async (body: NuevoLead): Promise<boolean> => {
    if (!token) return false;
    try {
      const { instagram, website } = splitInstagramOWeb(body.instagram);
      await api.post<Lead>("/admin/leads", { ...body, instagram, website }, token);
      toast(`Sumaste «${body.name}» a la lista`, "success");
      setAgregando(false);
      load();
      return true;
    } catch (err) {
      toast(getErrorMessage(err, "No se pudo agregar el comercio"), "error");
      return false;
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
          .get<LeadSummary>("/admin/leads/summary", token)
          .then(setSummary)
          .catch(() => undefined);
      }
    } catch (err) {
      toast(getErrorMessage(err, "No se pudo guardar"), "error");
    }
  };

  const exportCsv = () =>
    downloadCsv(leadsToCsv(leads), "comercios-a-captar.csv");

  const compu = useEsCompu();
  const botones = (
    <>
      {!agregando && (
        <Button size="sm" onClick={() => setAgregando(true)}>
          <PlusIcon size={16} /> Agregar comercio a mano
        </Button>
      )}
      <Button size="sm" variant="surface" onClick={exportCsv} disabled={leads.length === 0}>
        <DownloadIcon size={16} /> CSV
      </Button>
      <Button size="sm" variant="surface" onClick={() => window.print()} disabled={leads.length === 0}>
        <PrinterIcon size={16} /> Imprimir
      </Button>
    </>
  );
  const chips = summary && summary.total > 0 && (
    <div className="flex flex-wrap gap-2 max-lg:mt-4" role="group" aria-label="Filtrar por estado">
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
  const formulario = agregando && (
    <FormularioLead onGuardar={crearLead} onCancelar={() => setAgregando(false)} />
  );
  const vacio = (
    <EmptyState
      icon={<BuildingIcon size={28} />}
      title={filter === "todos" ? "Todavía no cargaste comercios" : "Ninguno en este estado"}
      queHacer={
        filter === "todos"
          ? "Tocá «Agregar comercio a mano» y cargá el primero: nombre, barrio y un teléfono o Instagram alcanzan. Después le vas marcando el estado y las notas."
          : "Probá con otro estado o con \"Todos\"."
      }
    />
  );
  const credito = (
    <>
      Los comercios que vienen de OpenStreetMap: datos ©{" "}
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
      barrio=""
      filtro={filter === "todos" ? "Todos" : LEAD_STATUS_LABELS[filter]}
    />
  );

  if (compu) {
    // Una tarjeta de herramientas (Agregar a mano, el único tomate, CSV e Imprimir) con los filtros por estado debajo, y los comercios en la
    // grilla, que se reparten el ancho.
    return (
      <>
        <div className="admin-grilla admin-grilla-alta print:hidden">
          <TarjetaAdmin className="admin-c12 admin-leads-tarjeta">
            <div className="admin-leads-barra">
              {botones}
            </div>
            {chips}
          </TarjetaAdmin>
          {formulario && <div className="admin-c12">{formulario}</div>}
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
                <LeadCard key={lead.id} lead={lead} onPatch={patchLead} />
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
        <div className="mt-3 flex items-center gap-2.5">
          {!agregando && (
            <Button size="md" className="min-w-0 flex-1 px-2 text-sm" onClick={() => setAgregando(true)}>
              <PlusIcon size={18} aria-hidden="true" /> Agregar comercio a mano
            </Button>
          )}
          <button type="button" aria-label="Descargar CSV" onClick={exportCsv} disabled={leads.length === 0} className={REDONDO}>
            <DownloadIcon size={20} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Imprimir" onClick={() => window.print()} disabled={leads.length === 0} className={REDONDO}>
            <PrinterIcon size={20} aria-hidden="true" />
          </button>
        </div>
        {formulario && <div className="mt-3">{formulario}</div>}

        {summary && summary.total > 0 && (
          <div className="mt-3">
            <Estados
              etiqueta="Filtrar por estado"
              elegido={filter}
              onElegir={(v) => setFilter(v as Filter)}
              opciones={[
                { valor: "todos", rotulo: "Todos", cuenta: summary.total },
                ...LEAD_STATUSES.map((e) => ({ valor: e, rotulo: LEAD_STATUS_LABELS[e], cuenta: summary.counts[e] ?? 0 })),
              ]}
            />
          </div>
        )}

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
          <ul className="mt-3 grid gap-3 md:grid-cols-2">
            {leads.map((lead) => (
              <LocalASumar key={lead.id} lead={lead} onPatch={patchLead} />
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

type PatchLead = (lead: Lead, body: { status?: LeadStatus; notes?: string }) => Promise<void>;

function EstadoDelLead({ lead, onPatch }: { lead: Lead; onPatch: PatchLead }) {
  return (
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
  );
}

function NotasDelLead({ lead, onPatch }: { lead: Lead; onPatch: PatchLead }) {
  const [notes, setNotes] = useState(lead.notes);
  useEffect(() => setNotes(lead.notes), [lead.notes]);
  return (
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
  );
}

function InstagramIcon() {
  return <IconoRed red="Instagram" className="size-5" />;
}

/** Celular y tablet: la tarjeta de papel, con cada forma de contacto en un botón. */
function LocalASumar({ lead, onPatch }: { lead: Lead; onPatch: PatchLead }) {
  const web = websiteHref(lead.website);
  const instagram = instagramHref(lead.instagram);
  const contactos = [
    lead.phone && { href: `tel:${lead.phone.replace(/[^\d+]/g, "")}`, nombre: `Llamar al ${lead.phone}`, Icon: PhoneIcon },
    lead.email && { href: `mailto:${lead.email}`, nombre: "Email", Icon: MailIcon },
    instagram && { href: instagram, nombre: "Instagram", Icon: InstagramIcon, afuera: true },
    web && { href: web, nombre: "Web", Icon: GlobeIcon, afuera: true },
    { href: mapsHref(lead), nombre: "Ver en Maps", Icon: MapPinIcon, afuera: true },
  ].filter((c) => !!c);
  return (
    <li className={`${TARJETA_PAPEL} p-4`}>
      <div className="flex min-w-0 items-start gap-3">
        <CuadroPapel size="lg">
          <StoreIcon size={24} />
        </CuadroPapel>
        <div className="min-w-0 flex-1">
          <p className="break-words text-body font-bold leading-snug text-ink">{lead.name}</p>
          <p className="break-words text-sm text-ink-soft">
            {[LEAD_KIND_LABELS[lead.kind], lead.barrio, lead.address].filter(Boolean).join(" · ")}
          </p>
          {lead.phone && <p className="text-sm text-ink-soft">{lead.phone}</p>}
          <p className="mt-1.5">
            <Etiqueta>Prioridad {priorityLabel(lead.priority).toLowerCase()}</Etiqueta>
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {contactos.map(({ href, nombre, Icon, afuera }) => (
          <a
            key={nombre}
            href={href}
            aria-label={nombre}
            className={REDONDO}
            {...(afuera ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          >
            <Icon size={20} aria-hidden="true" />
          </a>
        ))}
        {!lead.osm_ref.startsWith("manual/") && (
          <a
            href={osmHref(lead.osm_ref)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center px-2 text-sm font-medium text-ink-soft underline"
          >
            OSM
          </a>
        )}
      </div>
      <div className="mt-3 [&>select]:w-full">
        <EstadoDelLead lead={lead} onPatch={onPatch} />
      </div>
      <NotasDelLead lead={lead} onPatch={onPatch} />
    </li>
  );
}

function LeadCard({
  lead,
  onPatch,
}: {
  lead: Lead;
  onPatch: PatchLead;
}) {
  const web = websiteHref(lead.website);
  const instagram = instagramHref(lead.instagram);
  const priority = priorityLabel(lead.priority);

  return (
    <li className="tarjeta-compu flex-col">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{lead.name}</p>
          <p className="mt-0.5 text-sm text-ink-soft">
            {LEAD_KIND_LABELS[lead.kind]}
            {lead.barrio ? ` · ${lead.barrio}` : ""}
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
        {!lead.osm_ref.startsWith("manual/") && (
          <a href={osmHref(lead.osm_ref)} target="_blank" rel="noopener noreferrer" className="font-medium text-ink-soft underline">
            OSM
          </a>
        )}
      </div>

      <div className="mt-3 flex items-center gap-2">
        <EstadoDelLead lead={lead} onPatch={onPatch} />
      </div>
      <NotasDelLead lead={lead} onPatch={onPatch} />
    </li>
  );
}

type NuevoLead = {
  name: string;
  kind: LeadKind;
  barrio: string;
  phone: string;
  email: string;
  instagram: string;
  website: string;
  notes: string;
};

/** Alta a mano de un comercio: sólo el nombre es obligatorio. */
function FormularioLead({
  onGuardar,
  onCancelar,
}: {
  onGuardar: (body: NuevoLead) => Promise<boolean>;
  onCancelar: () => void;
}) {
  const [v, setV] = useState<NuevoLead>({
    name: "",
    kind: "restaurante",
    barrio: "",
    phone: "",
    email: "",
    instagram: "",
    website: "",
    notes: "",
  });
  const [guardando, setGuardando] = useState(false);
  const compu = useEsCompu();
  const set = (k: keyof NuevoLead) => (value: string) => setV((c) => ({ ...c, [k]: value }));
  const vacio = v.name.trim() === "";

  return (
    <form
      aria-label="Agregar comercio a mano"
      className={compu ? "tarjeta-suave min-w-0 p-4" : `${TARJETA_PAPEL} p-4`}
      onSubmit={async (e) => {
        e.preventDefault();
        if (vacio) return;
        setGuardando(true);
        await onGuardar(v);
        setGuardando(false);
      }}
    >
      <p className="font-semibold text-ink">Agregar comercio a mano</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <TextField label="Nombre del local" name="name" value={v.name} onChange={set("name")} required maxLength={200} />
        <label className="block text-sm font-medium text-ink">
          Rubro
          <select
            value={v.kind}
            onChange={(e) => set("kind")(e.target.value)}
            className={`${SELECT_CLASS} mt-1 w-full`}
          >
            {(Object.keys(LEAD_KIND_LABELS) as LeadKind[]).map((k) => (
              <option key={k} value={k}>
                {LEAD_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <TextField label="Barrio (opcional)" name="barrio" value={v.barrio} onChange={set("barrio")} maxLength={60} />
        <TextField label="Teléfono (opcional)" name="phone" type="tel" inputMode="tel" value={v.phone} onChange={set("phone")} maxLength={60} />
        <TextField label="Email (opcional)" name="email" type="email" inputMode="email" value={v.email} onChange={set("email")} maxLength={200} />
        <TextField label="Instagram o web (opcional)" name="instagram" value={v.instagram} onChange={set("instagram")} maxLength={300} />
      </div>
      <textarea
        aria-label="Notas"
        value={v.notes}
        maxLength={2000}
        rows={2}
        placeholder="Notas: cómo lo conociste, con quién hablar…"
        onChange={(e) => set("notes")(e.target.value)}
        className="campo mt-3 w-full resize-y px-3 py-2 text-sm text-ink"
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={vacio || guardando}
          motivoApagado={vacio ? "Escribí el nombre del comercio para guardar." : null}
        >
          {guardando ? "Guardando…" : "Guardar comercio"}
        </Button>
        <Button type="button" size="sm" variant="surface" onClick={onCancelar}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
