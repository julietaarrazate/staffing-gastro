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
import { INBOX_LIST_LIMIT, formatCount, inboxIncompleto, useAdminInbox } from "@/components/admin/AdminInbox";
import { CARGA_FALLIDA_TEXTO, ErrorBanner } from "@/components/ui";
import { useEsCelular, useEsCompu } from "@/lib/use-es-compu";
import { NAV } from "@/components/admin/secciones";
import { RecAdmin, RecAdminSkeleton, TarjetaAdmin } from "@/components/admin/CompuAdmin";
import HoyEnNumeros from "@/components/admin/HoyEnNumeros";
import AvisosApagados from "@/components/admin/AvisosApagados";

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

type Pendiente = {
  href: string;
  label: string;
  /** `null` = no se pudo saber: nunca se cuenta como «en cero». */
  count: string | null;
  n: number | null;
  action: string;
  /** Lo que dice la línea de ceros cuando no hay nada que hacer. */
  cero: string;
};

/**
 * Celular (Julieta, 2026-12-19): lo que espera una acción, con el número y un
 * toque para resolverlo; lo que está en cero se resume en UNA línea (sólo con
 * los que cargaron: uno que falló sigue como fila, «No pudimos cargar»); y
 * todas las secciones a la vista en dos columnas, sin arrastrar.
 */
function HoyCelular({ pendientes, loaded }: { pendientes: Pendiente[]; loaded: boolean }) {
  const { inbox } = useAdminInbox();
  const filas = pendientes.filter((p) => p.n === null || p.n > 0);
  const ceros = pendientes.filter((p) => p.n === 0).map((p) => p.cero);
  const linea = ceros.length ? `${ceros.join(", ")}.`.replace(/^./, (c) => c.toUpperCase()) : null;
  return (
    <div>
      <section aria-label="Pendientes" className="mt-1">
        {loaded ? (
          <>
            {filas.length > 0 && (
              <ul className="grid gap-1.5">
                {filas.map((p) => (
                  <li key={p.href}>
                    <Link href={p.href} className="tarjeta-suave admin-tarjeta-link admin-boton-fila flex min-h-12 items-center gap-3 px-4 py-1.5">
                      <span className={`w-9 shrink-0 text-xl font-extrabold ${p.n === null ? "text-ink-mute" : "text-ink"}`}>
                        {p.count ?? "—"}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm font-semibold text-ink">{p.label}</span>
                        <span className="block text-xs font-semibold text-ink-soft">
                          {p.n === null ? "No pudimos cargar" : `${p.action} →`}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {linea && (
              <p className={`px-1 text-sm font-medium text-ink-soft ${filas.length ? "mt-3" : ""}`} data-testid="hoy-ceros">
                {filas.length === 0 && ceros.length === pendientes.length ? "Todo al día. " : ""}
                {linea}
              </p>
            )}
          </>
        ) : (
          <div className="grid gap-2" aria-hidden>
            <StatCardSkeleton />
            <StatCardSkeleton />
          </div>
        )}
      </section>

      <section aria-label="Secciones del panel" className="mt-5">
        <SectionLabel>Secciones</SectionLabel>
        <ul className="mt-2 grid grid-cols-2 gap-1.5">
          {NAV.filter((item) => item.href !== "/admin").map((item) => {
            const badge = item.badge?.(inbox) ?? null;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="tarjeta-suave admin-tarjeta-link admin-boton-fila flex min-h-11 items-center justify-between gap-2 px-3.5 py-1.5 text-sm font-semibold text-ink"
                >
                  <span className="min-w-0 break-words">{item.label}</span>
                  {badge && (
                    <span className="shrink-0 rounded-full bg-danger-tint px-1.5 text-xs font-bold text-danger-text">
                      {badge}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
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
  const celular = useEsCelular();

  const encabezado = (
    <AdminHeading
      title={firstName && !celular ? `Hola, ${firstName}` : "Hoy"}
      subtitle="Lo que espera una acción tuya, y cómo viene la promesa de los 10 minutos."
    />
  );
  // Un turno en pausa espera a la administración (ADR-0057): va arriba de
  // todo y sólo cuando hay alguno, porque es la excepción y no un número más.
  const enPausa = inbox.openProblems ?? 0;
  const problemas = enPausa > 0 && (
    <p
      className="admin-c12 mb-3 flex items-start gap-2 rounded-2xl bg-card px-4 py-3 text-sm font-semibold text-ink ring-1 ring-line"
      data-testid="problemas-en-turnos"
    >
      <AlertTriangleIcon size={16} className="mt-0.5 shrink-0" aria-hidden />
      <span>
        {enPausa === 1
          ? "Hay 1 turno en pausa porque avisaron un problema."
          : `Hay ${enPausa} turnos en pausa porque avisaron un problema.`}{" "}
        <Link href="/admin/problemas" className="underline underline-offset-2">
          Resolver
        </Link>
      </span>
    </p>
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
          label="Consultas de soporte abiertas"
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
          doneLabel="Agregar uno a mano"
          action="Contactar"
        />
      </>
    );
    return (
      <div className="admin-grilla">
        {encabezado}
        <AvisosApagados />
        {problemas}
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

  const promesa = (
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
  );

  if (celular) {
    const num = (n: number | null, tope?: number) => (n === null ? null : tope === undefined ? String(n) : formatCount(n, tope));
    const pendientes: Pendiente[] = [
      { href: "/admin/en-vivo?filtro=urgentes", label: "Urgentes sin cubrir", n: inbox.urgentUncovered, count: num(inbox.urgentUncovered), action: "Ver en vivo", cero: "sin urgentes" },
      { href: "/admin/en-vivo?filtro=ausencias", label: "Ausencias de hoy", n: inbox.noShowsToday, count: num(inbox.noShowsToday), action: "Ver ausencias", cero: "sin ausencias" },
      { href: "/admin/verificacion", label: "Identidades por verificar", n: inbox.identities, count: num(inbox.identities, Infinity), action: "Revisar", cero: "identidades al día" },
      { href: "/admin/support", label: "Consultas de soporte abiertas", n: inbox.openTickets, count: num(inbox.openTickets, INBOX_LIST_LIMIT), action: "Responder", cero: "soporte al día" },
      { href: "/admin/leads", label: "Comercios sin contactar", n: inbox.newLeads, count: num(inbox.newLeads, Infinity), action: "Contactar", cero: "sin comercios por contactar" },
    ];
    return (
      <div>
        {encabezado}
        <AvisosApagados />
        {problemas}
        {avisoInbox}
        <HoyCelular pendientes={pendientes} loaded={loaded} />
        <HoyEnNumeros token={token} />
        {promesa}
      </div>
    );
  }

  return (
    <div>
      {encabezado}
      <AvisosApagados />
      {problemas}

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
                label="Consultas de soporte abiertas"
                count={inbox.openTickets === null ? null : formatCount(inbox.openTickets)}
                doneLabel="Al día"
                action="Responder"
              />
              <PendingCard
                href="/admin/leads"
                icon={<BuildingIcon size={14} />}
                label="Comercios sin contactar"
                count={inbox.newLeads === null ? null : formatCount(inbox.newLeads, Infinity)}
                doneLabel="Agregar uno a mano"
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

      {promesa}
    </div>
  );
}
