"use client";

// "Hoy": portada del panel de admin. Responde "¿qué necesita mi atención?":
// pendientes con contador y acceso directo, los turnos de hoy que apuran
// (urgentes sin cubrir y ausencias) y la promesa de los 10 minutos.
// Las métricas completas están en `/admin/metricas`.

import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import type { PlatformStats } from "@/lib/types";
import { useAuth } from "@/lib/auth-context";
import {
  AlertTriangleIcon,
  BuildingIcon,
  FlameIcon,
  MessageIcon,
  ShieldIcon,
} from "@/components/icons";
import {
  AdminHeading,
  SectionLabel,
  StatCard,
  StatCardSkeleton,
} from "@/components/admin/AdminStats";
import { formatCount, inboxIncompleto, useAdminInbox } from "@/components/admin/AdminInbox";
import { CARGA_FALLIDA_TEXTO, ErrorBanner } from "@/components/ui";
import { useEsCompu } from "@/lib/use-es-compu";
import { RecAdmin, RecAdminSkeleton, TarjetaAdmin } from "@/components/admin/CompuAdmin";
import HoyEnNumeros from "@/components/admin/HoyEnNumeros";

function PendingCard({
  href,
  icon,
  count,
  label,
  doneLabel,
  action,
  compu = false,
}: {
  href: string;
  icon: ReactNode;
  count: string | null;
  label: string;
  doneLabel: string;
  action: string;
  /** ADR-0033: la caja con borde de la tarjeta (sin el ícono). */
  compu?: boolean;
}) {
  const pending = count !== null && count !== "0";
  // Sin número no se sabe: nunca «Al día» ni «Ninguno» (eso afirma que no hay nada).
  const noCargo = count === null;
  if (compu) {
    return (
      <Link href={href} className="rec-compu rec-compu-link admin-tarjeta-link">
        <span className={`rec-compu-n ${pending ? "" : "rec-compu-n-quieto"}`}>{count ?? "—"}</span>
        <span className="rec-compu-l">{label}</span>
        <span className="rec-compu-a">
          {noCargo ? "No pudimos cargar" : pending ? `${action} →` : doneLabel}
        </span>
      </Link>
    );
  }
  return (
    <Link
      href={href}
      className="tarjeta-suave admin-tarjeta-link block p-5"
    >
      <div className="flex items-center gap-2 text-ink-soft">
        {icon}
        <p className="min-w-0 break-words text-xs font-medium">{label}</p>
      </div>
      <p className={`mt-1 text-2xl font-extrabold ${pending ? "text-ink" : "text-ink-mute"}`}>
        {count ?? "—"}
      </p>
      <p className="mt-1 text-sm font-semibold text-ink-soft">
        {noCargo ? "No pudimos cargar" : pending ? `${action} →` : doneLabel}
      </p>
    </Link>
  );
}

export default function AdminTodayPage() {
  const { token, user } = useAuth();
  const { inbox, loaded, reload } = useAdminInbox();
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [statsFailed, setStatsFailed] = useState(false);

  const loadStats = useCallback(() => {
    if (!token) return;
    setStatsFailed(false);
    api
      .get<PlatformStats>("/admin/stats", token)
      .then(setStats)
      .catch(() => setStatsFailed(true));
  }, [token]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const firstName = user?.full_name?.split(" ")[0];
  // ADR-0033: desde `lg`, tarjetas en la grilla de 12 (maqueta
  // `compu-tarjetas/admin-inicio.html`). Mismos números, enlaces y textos.
  const compu = useEsCompu();

  const encabezado = (
    <AdminHeading
      title={firstName ? `Hola, ${firstName}` : "Hoy"}
      subtitle="Lo que espera una acción tuya, y cómo viene la promesa de los 10 minutos."
    />
  );
  const avisoInbox = loaded && inboxIncompleto(inbox) && (
    <ErrorBanner message={`No pudimos cargar algunos números. ${CARGA_FALLIDA_TEXTO}`} onRetry={reload} />
  );

  if (compu) {
    const hoy = (
      <>
        <PendingCard
          compu
          href="/admin/en-vivo?filtro=urgentes"
          icon={null}
          label="Urgentes sin cubrir"
          count={inbox.urgentUncovered === null ? null : String(inbox.urgentUncovered)}
          doneLabel="Ninguno ahora"
          action="Ver en vivo"
        />
        <PendingCard
          compu
          href="/admin/en-vivo?filtro=ausencias"
          icon={null}
          label="Ausencias de hoy"
          count={inbox.noShowsToday === null ? null : String(inbox.noShowsToday)}
          doneLabel="Ninguna"
          action="Ver ausencias"
        />
      </>
    );
    const pendientes = (
      <>
        <PendingCard
          compu
          href="/admin/verificacion"
          icon={null}
          label="Identidades por verificar"
          count={inbox.identities === null ? null : formatCount(inbox.identities, Infinity)}
          doneLabel="Al día"
          action="Revisar"
        />
        <PendingCard
          compu
          href="/admin/support"
          icon={null}
          label="Tickets de soporte abiertos"
          count={inbox.openTickets === null ? null : formatCount(inbox.openTickets)}
          doneLabel="Al día"
          action="Responder"
        />
        <PendingCard
          compu
          href="/admin/leads"
          icon={null}
          label="Comercios sin contactar"
          count={inbox.newLeads === null ? null : formatCount(inbox.newLeads, Infinity)}
          doneLabel="Traer un barrio"
          action="Contactar"
        />
      </>
    );
    return (
      <div className="admin-grilla">
        {encabezado}
        {avisoInbox && <div className="admin-c12">{avisoInbox}</div>}
        <TarjetaAdmin titulo="Turnos de hoy" className="admin-c4 admin-hoy-ancho">
          <div className="rec-compu-grilla rec-compu-2">
            {loaded ? hoy : (<><RecAdminSkeleton /><RecAdminSkeleton /></>)}
          </div>
        </TarjetaAdmin>
        <TarjetaAdmin titulo="Pendientes" className="admin-c8 admin-hoy-ancho">
          <div className="rec-compu-grilla rec-compu-3">
            {loaded ? pendientes : (<><RecAdminSkeleton /><RecAdminSkeleton /><RecAdminSkeleton /></>)}
          </div>
        </TarjetaAdmin>
        <HoyEnNumeros token={token} />
        <TarjetaAdmin protagonista className="admin-c12 admin-promesa-compu">
          <div className="admin-promesa-grilla">
            <div>
              <h2 className="tarjeta-compu-titulo admin-promesa-titulo">
                La promesa: turno cubierto en menos de 10 minutos
              </h2>
              {stats && (
                <p className="admin-promesa-nota">
                  Sobre {stats.coverage_sample_size} turno{stats.coverage_sample_size === 1 ? "" : "s"} cubierto
                  {stats.coverage_sample_size === 1 ? "" : "s"} hasta ahora.{" "}
                  <Link href="/admin/metricas" className="underline">
                    Ver todas las métricas
                  </Link>
                </p>
              )}
            </div>
            {stats ? (
              <>
                <RecAdmin
                  grande
                  numero={stats.avg_time_to_fill_minutes === null ? "—" : `${stats.avg_time_to_fill_minutes.toFixed(0)} min`}
                  etiqueta="Tiempo promedio de cobertura"
                />
                <RecAdmin
                  grande
                  numero={stats.pct_filled_under_10_min === null ? "—" : `${stats.pct_filled_under_10_min.toFixed(0)}%`}
                  etiqueta="Cubiertos en menos de 10 min"
                />
              </>
            ) : statsFailed ? (
              <div className="admin-promesa-error">
                <ErrorBanner message={`No pudimos cargar los números. ${CARGA_FALLIDA_TEXTO}`} onRetry={loadStats} />
              </div>
            ) : (
              <>
                <RecAdminSkeleton />
                <RecAdminSkeleton />
              </>
            )}
          </div>
        </TarjetaAdmin>
      </div>
    );
  }

  return (
    <div>
      {encabezado}

      {avisoInbox}

      <div className="mt-6">
        <SectionLabel>Turnos de hoy</SectionLabel>
        <div className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
          {loaded ? (
            <>
              <PendingCard
                href="/admin/en-vivo?filtro=urgentes"
                icon={<FlameIcon size={14} />}
                label="Urgentes sin cubrir"
                count={inbox.urgentUncovered === null ? null : String(inbox.urgentUncovered)}
                doneLabel="Ninguno ahora"
                action="Ver en vivo"
              />
              <PendingCard
                href="/admin/en-vivo?filtro=ausencias"
                icon={<AlertTriangleIcon size={14} />}
                label="Ausencias de hoy"
                count={inbox.noShowsToday === null ? null : String(inbox.noShowsToday)}
                doneLabel="Ninguna"
                action="Ver ausencias"
              />
            </>
          ) : (
            <>
              <StatCardSkeleton />
              <StatCardSkeleton />
            </>
          )}
        </div>
      </div>

      <div className="mt-8">
        <SectionLabel>Pendientes</SectionLabel>
        <div className="mt-2 grid gap-3 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
          {loaded ? (
            <>
              <PendingCard
                href="/admin/verificacion"
                icon={<ShieldIcon size={14} />}
                label="Identidades por verificar"
                count={inbox.identities === null ? null : formatCount(inbox.identities, Infinity)}
                doneLabel="Al día"
                action="Revisar"
              />
              <PendingCard
                href="/admin/support"
                icon={<MessageIcon size={14} />}
                label="Tickets de soporte abiertos"
                count={inbox.openTickets === null ? null : formatCount(inbox.openTickets)}
                doneLabel="Al día"
                action="Responder"
              />
              <PendingCard
                href="/admin/leads"
                icon={<BuildingIcon size={14} />}
                label="Comercios sin contactar"
                count={inbox.newLeads === null ? null : formatCount(inbox.newLeads, Infinity)}
                doneLabel="Traer un barrio"
                action="Contactar"
              />
            </>
          ) : (
            <>
              <StatCardSkeleton />
              <StatCardSkeleton />
              <StatCardSkeleton />
            </>
          )}
        </div>
      </div>

      <HoyEnNumeros token={token} />

      <div className="mt-8">
        <SectionLabel>La promesa: turno cubierto en menos de 10 minutos</SectionLabel>
        {stats ? (
          <>
            <div className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
              <StatCard
                label="Tiempo promedio de cobertura"
                value={
                  stats.avg_time_to_fill_minutes === null
                    ? "—"
                    : `${stats.avg_time_to_fill_minutes.toFixed(0)} min`
                }
              />
              <StatCard
                label="Cubiertos en menos de 10 min"
                value={
                  stats.pct_filled_under_10_min === null
                    ? "—"
                    : `${stats.pct_filled_under_10_min.toFixed(0)}%`
                }
              />
            </div>
            <p className="mt-1.5 px-1 text-xs text-ink-soft">
              Sobre {stats.coverage_sample_size} turno
              {stats.coverage_sample_size === 1 ? "" : "s"} cubierto
              {stats.coverage_sample_size === 1 ? "" : "s"} hasta ahora.{" "}
              <Link href="/admin/metricas" className="underline">
                Ver todas las métricas
              </Link>
            </p>
          </>
        ) : statsFailed ? (
          <ErrorBanner message={`No pudimos cargar los números. ${CARGA_FALLIDA_TEXTO}`} onRetry={loadStats} />
        ) : (
          <div className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]" aria-hidden>
            <StatCardSkeleton />
            <StatCardSkeleton />
          </div>
        )}
      </div>
    </div>
  );
}
