"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import { AdminHeading } from "@/components/admin/AdminStats";
import { AdminSupportTicket, TICKET_CATEGORY_LABELS, TicketStatus } from "@/lib/types";
import { formatShiftDate, formatShiftTime } from "@/lib/datetime";
import {
  CardSkeletons,
  CuadroPapel,
  EmptyState,
  ErrorBanner,
  Renglon,
  SegmentedControl,
  TirarParaActualizar,
} from "@/components/ui";
import { ChevronRightIcon, MessageIcon, RefreshIcon } from "@/components/icons";
import BloqueAdmin, { Etiqueta, REDONDO, TarjetaPapel } from "@/components/admin/BloqueAdmin";
import { INBOX_LIST_LIMIT, formatCount, useAdminInbox } from "@/components/admin/AdminInbox";
import { AdminCola } from "@/components/admin/PantallaAdmin";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { useEsCompu } from "@/lib/use-es-compu";
import estilos from "@/components/admin/bloque2.module.css";

type Filter = TicketStatus | "todos";

export default function AdminSupportPage() {
  // El control de acceso lo hace `app/admin/PanelAdmin.tsx`.
  const { token } = useAuth();
  const [tickets, setTickets] = useState<AdminSupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("abierto");

  const [actualizando, setActualizando] = useState(false);
  /** Cuándo llegó lo que se ve. */
  const [aLas, setALas] = useState<string | null>(null);
  // Sólo vale la respuesta del último pedido: la de otro filtro llega tarde.
  const ultimo = useRef(0);

  // `sobreLaLista`: la lista queda a la vista mientras se renueva, y también si falla.
  const load = useCallback(
    async (sobreLaLista = false) => {
      if (!token) return;
      const pedido = ++ultimo.current;
      if (!sobreLaLista) setLoading(true);
      try {
        const data = await api.get<AdminSupportTicket[]>(
          `/support/tickets${filter === "todos" ? "" : `?status=${filter}`}`,
          token
        );
        if (pedido !== ultimo.current) return;
        setTickets(data);
        setError(null);
        setALas(new Date().toISOString());
      } catch (err) {
        if (pedido !== ultimo.current) return;
        if (!sobreLaLista) setTickets([]);
        setError(getErrorMessage(err, "No se pudieron cargar las consultas"));
      } finally {
        if (pedido === ultimo.current) setLoading(false);
      }
    },
    [token, filter]
  );

  useEffect(() => {
    void load();
  }, [load]);

  // ADR-0033 (maqueta `compu-tarjetas/admin-soporte.html`): Abiertos / Cerrados /
  // Todos en el encabezado y los tickets en la grilla, que se reparten el ancho.
  const compu = useEsCompu();
  const bajada = "Problemas reportados por trabajadores y comercios.";
  const encabezado = <AdminHeading title="Soporte" subtitle={bajada} />;
  // Las cifras del bloque (celular y tablet). Las abiertas ya las sabe el
  // panel; las cerradas se piden aparte. `null` = no se sabe: «—».
  const { inbox, reload } = useAdminInbox();
  const [cerradas, setCerradas] = useState<number | null>(null);
  const contarCerradas = useCallback(async () => {
    if (!token || compu) return;
    try {
      setCerradas((await api.get<AdminSupportTicket[]>(`/support/tickets?status=cerrado&limit=${INBOX_LIST_LIMIT}`, token)).length);
    } catch {
      // La cifra que ya se ve (o «—») queda.
    }
  }, [token, compu]);
  useEffect(() => {
    void contarCerradas();
  }, [contarCerradas]);
  // El botón y el tirón hacen lo mismo: la lista y las dos cifras del bloque.
  const actualizar = async () => {
    setActualizando(true);
    reload();
    // Si todavía carga (recién se cambió de filtro), lo que se ve es de otra pestaña: no se conserva.
    await Promise.all([load(!loading), contarCerradas()]);
    setActualizando(false);
  };
  const pestanas = (
    <SegmentedControl
      variante="segmentado"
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
      queHacer="Cuando alguien reporte un problema, va a aparecer en esta lista."
    />
  );
  // La referencia al turno o al comercio va como texto: el link está en el detalle.
  const referencia = (t: AdminSupportTicket) =>
    t.shift_title
      ? `Turno: ${t.shift_title}${t.shift_start_at ? ` · ${formatShiftDate(t.shift_start_at)}` : ""}`
      : t.company_name
        ? `Comercio: ${t.company_name}`
        : null;
  const quien = (t: AdminSupportTicket) =>
    `${t.user_full_name} · ${t.user_role === "worker" ? "Trabajador" : "Comercio"} · ${TICKET_CATEGORY_LABELS[t.category]}`;
  const mensajes = (n: number) => `${n} mensaje${n !== 1 ? "s" : ""}`;
  const tarjetas = tickets.map((t) => (
    <Link
      key={t.id}
      href={`/support/${t.id}`}
      className="tarjeta-compu admin-tarjeta-link block min-w-0"
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <p className="min-w-0 break-words font-semibold text-ink">{t.subject}</p>
        <span className="shrink-0">
          <Etiqueta punto={t.status === "abierto"}>{t.status === "abierto" ? "Abierto" : "Cerrado"}</Etiqueta>
        </span>
      </div>
      <p className="mt-1 break-words text-sm text-ink-soft">{quien(t)}</p>
      {referencia(t) && <p className="mt-1 break-words text-sm text-ink-soft">{referencia(t)}</p>}
      <p className="mt-1 text-xs text-ink-soft">{mensajes(t.message_count)}</p>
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
            <ErrorBanner message={error} onRetry={() => void load()} />
          </div>
        )}
        {!loading && !error && tickets.length === 0 && <TarjetaAdmin className="admin-c12">{vacio}</TarjetaAdmin>}
        {!loading && !error && tickets.length > 0 && <div className="admin-lista-3">{tarjetas}</div>}
      </div>
    );
  }

  return (
    <TirarParaActualizar alActualizar={actualizar}>
      {encabezado}

      <BloqueAdmin
        titulo="Soporte"
        bajada={bajada}
        cifras={[
          {
            valor: inbox.openTickets === null ? null : formatCount(inbox.openTickets),
            rotulo: inbox.openTickets === 1 ? "Abierto" : "Abiertos",
          },
          {
            valor: cerradas === null ? null : formatCount(cerradas),
            rotulo: cerradas === 1 ? "Cerrado" : "Cerrados",
          },
        ]}
      >
        <SegmentedControl<Filter>
          variante="negro"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "abierto", label: "Abiertos" },
            { value: "cerrado", label: "Cerrados" },
            { value: "todos", label: "Todos" },
          ]}
        />
      </BloqueAdmin>

      <div className="mt-3 flex items-center justify-between gap-3 px-1">
        <p className="min-w-0 text-sm text-ink-soft" aria-live="polite">
          {aLas ? `Actualizado ${formatShiftTime(aLas)}` : ""}
        </p>
        <button type="button" aria-label="Actualizar" onClick={() => void actualizar()} disabled={actualizando || loading} className={REDONDO}>
          <RefreshIcon size={20} className={actualizando ? "motion-safe:animate-spin" : ""} aria-hidden="true" />
        </button>
      </div>

      {loading && <div className="mt-3"><CardSkeletons /></div>}
      {error && <div className="mt-3"><ErrorBanner message={error} onRetry={() => void load()} /></div>}

      {!loading && !error && tickets.length === 0 && <div className="mt-3">{vacio}</div>}

      {!loading && tickets.length > 0 && (
        <TarjetaPapel className="mt-3 px-3">
          <ul className="divide-y divide-line">
            {tickets.map((t) => (
              <Renglon
                key={t.id}
                href={`/support/${t.id}`}
                className={estilos.conEtiqueta}
                icono={
                  <CuadroPapel>
                    <MessageIcon size={19} />
                  </CuadroPapel>
                }
                titulo={t.subject}
                detalle={quien(t)}
                derecha={
                  <span className="flex items-center gap-1.5">
                    <Etiqueta punto={t.status === "abierto"}>{t.status === "abierto" ? "Abierto" : "Cerrado"}</Etiqueta>
                    <ChevronRightIcon size={18} aria-hidden="true" className="shrink-0 text-ink-soft" />
                  </span>
                }
              >
                {referencia(t) && <span className="block text-xs leading-snug text-ink-soft">{referencia(t)}</span>}
                <span className="block text-xs leading-snug text-ink-soft">{mensajes(t.message_count)}</span>
              </Renglon>
            ))}
          </ul>
        </TarjetaPapel>
      )}
    </TirarParaActualizar>
  );
}
