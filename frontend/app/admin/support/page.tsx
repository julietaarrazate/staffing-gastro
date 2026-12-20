"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import { AdminHeading } from "@/components/admin/AdminStats";
import { AdminSupportTicket, TICKET_CATEGORY_LABELS, TicketStatus } from "@/lib/types";
import { formatShiftDate } from "@/lib/datetime";
import {
  Badge,
  CardSkeletons,
  EmptyState,
  ErrorBanner,
  SegmentedControl,
} from "@/components/ui";
import { MessageIcon } from "@/components/icons";
import { AdminCola } from "@/components/admin/PantallaAdmin";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { useEsCompu } from "@/lib/use-es-compu";

type Filter = TicketStatus | "todos";

export default function AdminSupportPage() {
  // El control de acceso lo hace `app/admin/PanelAdmin.tsx`.
  const { token } = useAuth();
  const [tickets, setTickets] = useState<AdminSupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("abierto");

  const load = useCallback(() => {
    if (!token) return;
    setLoading(true);
    api
      .get<AdminSupportTicket[]>(
        `/support/tickets${filter === "todos" ? "" : `?status=${filter}`}`,
        token
      )
      .then((data) => {
        setTickets(data);
        setError(null);
      })
      .catch((err) => setError(getErrorMessage(err, "No se pudieron cargar las consultas")))
      .finally(() => setLoading(false));
  }, [token, filter]);

  useEffect(() => {
    load();
  }, [load]);

  // ADR-0033 (maqueta `compu-tarjetas/admin-soporte.html`): Abiertos / Cerrados /
  // Todos en el encabezado y los tickets en la grilla de 3.
  const compu = useEsCompu();
  const encabezado = <AdminHeading title="Soporte" subtitle="Problemas reportados por trabajadores y comercios." />;
  const pestanas = (
    <SegmentedControl
      variante={compu ? "segmentado" : "raya"}
      value={filter}
      onChange={(v) => setFilter(v as Filter)}
      options={[
        { value: "abierto", label: "Abiertos" },
        { value: "cerrado", label: "Cerrados" },
        { value: "todos", label: "Todos" },
      ]}
    />
  );
  const vacio = (
    <EmptyState
      icon={<MessageIcon size={28} />}
      title="No hay consultas acá"
      subtitle="Cuando alguien reporte un problema, va a aparecer en esta lista."
    />
  );
  const tarjetas = tickets.map((t) => (
    <Link
      key={t.id}
      href={`/support/${t.id}`}
      className={`${compu ? "tarjeta-compu" : "tarjeta-suave p-4"} admin-tarjeta-link block min-w-0`}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <p className={`min-w-0 ${compu ? "break-words" : "truncate"} font-semibold text-ink`}>{t.subject}</p>
        <Badge className="shrink-0" tone={t.status === "abierto" ? "secondary" : "neutral"}>
          {t.status === "abierto" ? "Abierto" : "Cerrado"}
        </Badge>
      </div>
      <p className="mt-1 break-words text-sm text-ink-soft">
        {t.user_full_name} · {t.user_role === "worker" ? "Trabajador" : "Comercio"} ·{" "}
        {TICKET_CATEGORY_LABELS[t.category]}
      </p>
      {/* La tarjeta entera es un link: la referencia va como texto, el
          link al turno o al comercio está en el detalle del ticket. */}
      {(t.shift_title || t.company_name) && (
        <p className="mt-1 break-words text-sm text-ink-soft">
          {t.shift_title
            ? `Turno: ${t.shift_title}${t.shift_start_at ? ` · ${formatShiftDate(t.shift_start_at)}` : ""}`
            : `Comercio: ${t.company_name}`}
        </p>
      )}
      <p className="mt-1 text-xs text-ink-soft">
        {t.message_count} mensaje{t.message_count !== 1 ? "s" : ""}
      </p>
    </Link>
  ));

  if (compu) {
    return (
      <div className="admin-grilla admin-grilla-alta">
        {encabezado}
        <AdminCola>{pestanas}</AdminCola>
        {loading && (
          <div className="admin-c12">
            <CardSkeletons />
          </div>
        )}
        {error && (
          <div className="admin-c12">
            <ErrorBanner message={error} onRetry={load} />
          </div>
        )}
        {!loading && !error && tickets.length === 0 && <TarjetaAdmin className="admin-c12">{vacio}</TarjetaAdmin>}
        {!loading && !error && tickets.length > 0 && <div className="admin-lista-3">{tarjetas}</div>}
      </div>
    );
  }

  return (
    <div>
      {encabezado}

      <div className="mt-4">{pestanas}</div>

      {loading && <div className="mt-5"><CardSkeletons /></div>}
      {error && <div className="mt-5"><ErrorBanner message={error} onRetry={load} /></div>}

      {!loading && !error && tickets.length === 0 && <div className="mt-5">{vacio}</div>}

      {!loading && !error && tickets.length > 0 && (
        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-[repeat(auto-fill,minmax(360px,1fr))]">
          {tarjetas}
        </div>
      )}
    </div>
  );
}
