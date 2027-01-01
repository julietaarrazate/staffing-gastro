"use client";

// "Hoy": portada del panel de admin. Responde "¿qué necesita mi atención?":
// pendientes con contador y acceso directo, los turnos de hoy que apuran
// (urgentes sin cubrir y ausencias) y la promesa de los 10 minutos.
// Las métricas completas están en `/admin/metricas`.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import type { PlatformStats } from "@/lib/types";
import { useAuth } from "@/lib/auth-context";
import {
  AlertTriangleIcon,
  ChevronRightIcon,
  FlameIcon,
  IdCardIcon,
  MapPinIcon,
  MessageIcon,
  StoreIcon,
  UserXIcon,
} from "@/components/icons";
import {
  AdminHeading,
  SectionLabel,
  StatCardSkeleton,
} from "@/components/admin/AdminStats";
import { INBOX_LIST_LIMIT, formatCount, inboxIncompleto, useAdminInbox } from "@/components/admin/AdminInbox";
import { CARGA_FALLIDA_TEXTO, CuadroPapel, ErrorBanner, Renglon, Skeleton } from "@/components/ui";
import BloqueAdmin, { CifrasPapel, HojaEnBloque, Seccion } from "@/components/admin/BloqueAdmin";
import { useEsCelular, useEsCompu } from "@/lib/use-es-compu";
import { NAV } from "@/components/admin/secciones";
import { RecAdmin, RecAdminSkeleton, TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { AdminCola } from "@/components/admin/PantallaAdmin";
import HoyEnNumeros from "@/components/admin/HoyEnNumeros";
import AvisosApagados from "@/components/admin/AvisosApagados";

function PendingCard({
  Icon,
  href,
  count,
  label,
  doneLabel,
  action,
}: {
  Icon: typeof FlameIcon;
  href: string;
  count: string | null;
  label: string;
  doneLabel: string;
  action: string;
}) {
  const pending = count !== null && count !== "0";
  // Sin número no se sabe: nunca «Al día» ni «Ninguno» (eso afirma que no hay nada).
  const noCargo = count === null;
  // ADR-0033; desde el 2026-12-27 con el mismo ícono que lleva en el celular.
  return (
    <Link href={href} className="rec-compu rec-compu-link admin-tarjeta-link">
      <span className="mb-1 block">
        <CuadroPapel>
          <Icon size={19} />
        </CuadroPapel>
      </span>
      <span className={`rec-compu-n ${pending ? "" : "rec-compu-n-quieto"}`}>{count ?? "—"}</span>
      <span className="rec-compu-l">{label}</span>
      <span className="rec-compu-a">{noCargo ? "No pudimos cargar" : pending ? `${action} →` : doneLabel}</span>
    </Link>
  );
}

const ART = "America/Argentina/Buenos_Aires";

type Pendiente = {
  href: string;
  label: string;
  Icon: typeof FlameIcon;
  /** `null` = no se pudo saber: nunca se cuenta como «en cero». */
  count: string | null;
  n: number | null;
  action: string;
  /** Lo que dice la línea de ceros cuando no hay nada que hacer. */
  cero: string;
};

/**
 * Celular y tablet: el bloque con lo que apura y, apoyada, la hoja con lo que
 * espera una acción (Julieta eligió la propuesta el 2026-12-27). Arriba de
 * todo, el turno en pausa; lo que está en cero se resume en UNA línea (sólo con
 * lo que cargó: lo que falló sigue como renglón, «No pudimos cargar»).
 */
/**
 * Lo que espera una decisión de la administración, de cualquier día: turnos en
 * pausa por un aviso de problema (ADR-0057) y llegadas avisadas sin ubicación
 * que el comercio no confirmó (ADR-0061). Las dos se resuelven en «Problemas».
 */
function loQueEspera(enPausa: number, llegadas: number): { titulo: string; porque: string; frase: string } | null {
  const total = enPausa + llegadas;
  if (total === 0) return null;
  if (llegadas === 0) {
    return {
      titulo: enPausa === 1 ? "1 turno en pausa" : `${enPausa} turnos en pausa`,
      porque: "Avisaron un problema",
      frase:
        enPausa === 1
          ? "Hay 1 turno en pausa porque avisaron un problema."
          : `Hay ${enPausa} turnos en pausa porque avisaron un problema.`,
    };
  }
  if (enPausa === 0) {
    const titulo = llegadas === 1 ? "1 llegada sin confirmar" : `${llegadas} llegadas sin confirmar`;
    return {
      titulo,
      porque: "Avisó que llegó y el comercio no lo confirmó",
      frase: `Hay ${titulo}: la persona avisó que llegó y el comercio no lo confirmó.`,
    };
  }
  return {
    titulo: `${total} turnos esperan tu decisión`,
    porque: "Problemas avisados y llegadas sin confirmar",
    frase: `Hay ${total} turnos que esperan tu decisión: problemas avisados y llegadas sin confirmar.`,
  };
}

function BloqueHoy({
  pendientes,
  loaded,
  enPausa,
  llegadas,
}: {
  pendientes: Pendiente[];
  loaded: boolean;
  enPausa: number;
  llegadas: number;
}) {
  const espera = loQueEspera(enPausa, llegadas);
  const filas = pendientes.filter((p) => p.n === null || p.n > 0);
  const ceros = pendientes.filter((p) => p.n === 0).map((p) => p.cero);
  const linea = ceros.length ? `${ceros.join(", ")}.`.replace(/^./, (c) => c.toUpperCase()) : null;
  const todoAlDia = filas.length === 0 && espera === null && ceros.length === pendientes.length;
  const [urgentes, ausencias] = pendientes;
  const apura = (urgentes.n ?? 0) + (ausencias.n ?? 0) + enPausa + llegadas > 0;
  const fecha = new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone: ART });
  return (
    <BloqueAdmin
      titulo="Hoy"
      bajada={
        <>
          <span className="inline-block first-letter:uppercase">{fecha}.</span>
          {loaded && apura && (
            <>
              {" "}
              Lo que <strong>apura</strong>:
            </>
          )}
        </>
      }
      cifras={[
        { valor: loaded ? urgentes.count : null, rotulo: urgentes.n === 1 ? "Urgente sin cubrir" : "Urgentes sin cubrir" },
        { valor: loaded ? ausencias.count : null, rotulo: ausencias.n === 1 ? "Ausencia de hoy" : "Ausencias de hoy" },
      ]}
    >
      <HojaEnBloque>
        <section aria-label="Pendientes">
          {loaded ? (
            <>
              {espera && (
                <div data-testid="problemas-en-turnos" className="flex min-h-[72px] flex-wrap items-center gap-3 px-1 py-2.5">
                  <CuadroPapel>
                    <AlertTriangleIcon size={19} />
                  </CuadroPapel>
                  <p className="min-w-[8rem] flex-1 text-ink">
                    <span className="block text-fila font-bold leading-snug">
                      {espera.titulo}
                    </span>{" "}
                    <span className="block text-xs leading-snug text-ink-soft">{espera.porque}</span>
                  </p>
                  <Link
                    href="/admin/problemas"
                    className="boton-relieve inline-flex min-h-11 items-center justify-center bg-primary px-4 text-sm font-bold text-night"
                  >
                    Resolver
                  </Link>
                </div>
              )}
              {filas.length > 0 && (
                <ul className={`divide-y divide-line ${espera ? "border-t border-line" : ""}`}>
                  {filas.map((p) => (
                    <Renglon
                      key={p.href}
                      href={p.href}
                      icono={
                        <CuadroPapel>
                          <p.Icon size={19} />
                        </CuadroPapel>
                      }
                      titulo={p.label}
                      detalle={p.n === null ? "No pudimos cargar" : p.action}
                      derecha={
                        <span className="flex items-center gap-2">
                          <span className={`text-xl font-black tabular-nums ${p.n === null ? "text-ink-mute" : "text-ink"}`}>{p.count ?? "—"}</span>
                          <ChevronRightIcon size={18} aria-hidden="true" className="text-ink-soft" />
                        </span>
                      }
                    />
                  ))}
                </ul>
              )}
              {linea && (
                <p
                  className={`px-1 py-3 text-sm font-medium text-ink-soft ${filas.length || espera ? "border-t border-line" : ""}`}
                  data-testid="hoy-ceros"
                >
                  {todoAlDia ? "Todo al día. " : ""}
                  {linea}
                </p>
              )}
            </>
          ) : (
            <div className="grid gap-4 py-4" aria-hidden>
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          )}
        </section>
      </HojaEnBloque>
    </BloqueAdmin>
  );
}

/** Todas las secciones a la vista, sin arrastrar (Julieta, 2026-12-19). En la tablet y la compu está el menú. */
function Secciones() {
  const { inbox } = useAdminInbox();
  return (
    <section aria-label="Secciones del panel" className="mt-6">
      <SectionLabel>Secciones</SectionLabel>
      <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))] gap-x-1 gap-y-5">
        {NAV.filter((item) => item.href !== "/admin").map((item) => (
          <li key={item.href} className="min-w-0">
            <Seccion item={item} badge={item.badge?.(inbox) ?? null} />
          </li>
        ))}
      </ul>
    </section>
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
  // Ídem una llegada avisada sin ubicación que el comercio no confirmó (ADR-0061).
  const llegadas = inbox.arrivalReviews ?? 0;
  const espera = loQueEspera(enPausa, llegadas);
  const problemas = espera && (
    <p
      className="tarjeta-compu admin-c12 flex items-start gap-2 text-sm font-semibold text-ink"
      data-testid="problemas-en-turnos"
    >
      <AlertTriangleIcon size={16} className="mt-0.5 shrink-0" aria-hidden />
      <span>
        {espera.frase}{" "}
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
          Icon={FlameIcon}
          href="/admin/en-vivo?filtro=urgentes"
          label="Urgentes sin cubrir"
          count={inbox.urgentUncovered === null ? null : String(inbox.urgentUncovered)}
          doneLabel="Ninguno ahora"
          action="Ver en vivo"
        />
        <PendingCard
          Icon={UserXIcon}
          href="/admin/en-vivo?filtro=ausencias"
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
          Icon={IdCardIcon}
          href="/admin/verificacion"
          label="Identidades por verificar"
          count={inbox.identities === null ? null : formatCount(inbox.identities, Infinity)}
          doneLabel="Al día"
          action="Revisar"
        />
        <PendingCard
          Icon={MapPinIcon}
          href="/admin/locales"
          label="Locales por validar"
          count={inbox.pendingLocations === null ? null : formatCount(inbox.pendingLocations, Infinity)}
          doneLabel="Al día"
          action="Revisar"
        />
        <PendingCard
          Icon={MessageIcon}
          href="/admin/support"
          label="Consultas de soporte abiertas"
          count={inbox.openTickets === null ? null : formatCount(inbox.openTickets)}
          doneLabel="Al día"
          action="Responder"
        />
        <PendingCard
          Icon={StoreIcon}
          href="/admin/leads"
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
        <AdminCola>
          <AvisosApagados />
        </AdminCola>
        {problemas}
        {avisoInbox && <div className="admin-c12">{avisoInbox}</div>}
        <TarjetaAdmin titulo="Turnos de hoy" className="admin-c4 admin-hoy-ancho">
          <div className="rec-compu-grilla rec-compu-2">
            {loaded ? hoy : (<><RecAdminSkeleton /><RecAdminSkeleton /></>)}
          </div>
        </TarjetaAdmin>
        <TarjetaAdmin titulo="Pendientes" className="admin-c8 admin-hoy-ancho">
          <div className="rec-compu-grilla rec-compu-4">
            {loaded ? pendientes : (<><RecAdminSkeleton /><RecAdminSkeleton /><RecAdminSkeleton /><RecAdminSkeleton /></>)}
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
          <div className="mt-2">
            <CifrasPapel
              cifras={[
                [
                  "Tiempo promedio de cobertura",
                  stats.avg_time_to_fill_minutes === null ? "—" : `${stats.avg_time_to_fill_minutes.toFixed(0)} min`,
                ],
                [
                  "Cubiertos en menos de 10 min",
                  stats.pct_filled_under_10_min === null ? "—" : `${stats.pct_filled_under_10_min.toFixed(0)}%`,
                ],
              ]}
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

  const num = (n: number | null, tope?: number) => (n === null ? null : tope === undefined ? String(n) : formatCount(n, tope));
  const pendientes: Pendiente[] = [
    { href: "/admin/en-vivo?filtro=urgentes", label: "Urgentes sin cubrir", Icon: FlameIcon, n: inbox.urgentUncovered, count: num(inbox.urgentUncovered), action: "Ver en vivo", cero: "sin urgentes" },
    { href: "/admin/en-vivo?filtro=ausencias", label: "Ausencias de hoy", Icon: UserXIcon, n: inbox.noShowsToday, count: num(inbox.noShowsToday), action: "Ver ausencias", cero: "sin ausencias" },
    { href: "/admin/verificacion", label: "Identidades por verificar", Icon: IdCardIcon, n: inbox.identities, count: num(inbox.identities, Infinity), action: "Revisar", cero: "identidades al día" },
    { href: "/admin/locales", label: "Locales por validar", Icon: MapPinIcon, n: inbox.pendingLocations, count: num(inbox.pendingLocations, Infinity), action: "Revisar", cero: "sin locales por validar" },
    { href: "/admin/support", label: "Consultas de soporte", Icon: MessageIcon, n: inbox.openTickets, count: num(inbox.openTickets, INBOX_LIST_LIMIT), action: "Responder", cero: "soporte al día" },
    { href: "/admin/leads", label: "Comercios sin contactar", Icon: StoreIcon, n: inbox.newLeads, count: num(inbox.newLeads, Infinity), action: "Contactar", cero: "sin comercios por contactar" },
  ];
  return (
    <div>
      {encabezado}
      <AvisosApagados />
      {avisoInbox && <div className="mb-3">{avisoInbox}</div>}
      <BloqueHoy pendientes={pendientes} loaded={loaded} enPausa={enPausa} llegadas={llegadas} />
      {celular && <Secciones />}
      <HoyEnNumeros token={token} />
      {promesa}
    </div>
  );
}
