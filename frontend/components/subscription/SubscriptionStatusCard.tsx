"use client";

import { useState } from "react";
import { Subscription } from "@/lib/types";
import { formatArs, plural } from "@/lib/format";
import { Badge, Button, Card } from "@/components/ui";
import { AlertTriangleIcon } from "@/components/icons";
import { formatShiftDate } from "@/lib/datetime";
import { BETA_SIN_TOPE_TEXT, accionesDelPlanActual, limiteExigido, usoSinTopeText } from "@/lib/subscription";

const STATUS_TONE: Record<string, { tone: "primary" | "secondary" | "danger" | "neutral"; label: string }> = {
  pendiente: { tone: "primary", label: "Falta pagar" },
  activa: { tone: "secondary", label: "Activo" },
  vencida: { tone: "danger", label: "Vencido" },
  cancelada: { tone: "neutral", label: "Cancelado" },
};

/**
 * Estado del plan actual del comercio (ADR-0005, Fase 1): plan, turnos usados
 * vs. límite del mes con barra de progreso, y aviso + CTA cuando está
 * cerca/al límite. `planName` viene de cruzar `plan_code` con `/subscription/plans`
 * porque el endpoint de estado no trae el nombre.
 *
 * Desde `lg` (ADR-0032, revisión del 2026-11-30) es una franja a todo el
 * ancho de la hoja, en las mismas tres columnas que los planes de abajo: a la
 * izquierda el nombre y el precio, en el medio el uso del mes y a la derecha
 * el estado y la nota de la beta; los avisos (pagar, límite) a todo el ancho
 * debajo. El orden del DOM es el del celular: la grilla lo acomoda.
 *
 * `enTarjetas` (ADR-0033, 2026-12-05; la compu desde `lg`): en vez de una sola
 * tarjeta devuelve las dos de la fila de arriba de Mi plan, «Tu plan» (8
 * columnas, la protagonista, con el estado, el precio, la nota de la beta y
 * los avisos con sus acciones) y «Este mes» (4, el uso del mes). La lógica, los
 * textos y quién lleva el ámbar son los mismos; el contenedor es quien las
 * pone en la grilla (`grilla-compu`).
 */
export default function SubscriptionStatusCard({
  subscription,
  planName,
  onUpgrade,
  onPay,
  ahora,
  ambarArriba = false,
  enTarjetas = false,
}: {
  subscription: Subscription;
  planName: string;
  onUpgrade: () => void;
  /** Cobro prendido (ADR-0022): ir a pagar el mes del plan actual. */
  onPay?: () => void;
  /** La hora con la que la pantalla decide qué está vencido: con la misma, la
   *  tarjeta y la pantalla no pueden discrepar sobre quién lleva el ámbar. */
  ahora?: number;
  /** Arriba ya hay una acción en ámbar (el aviso del plan elegido): acá no. */
  ambarArriba?: boolean;
  /** Las dos tarjetas de la compu (ADR-0033) en lugar de la franja. */
  enTarjetas?: boolean;
}) {
  const { max_turnos_mes, turnos_usados_mes, status, price_ars } = subscription;
  const billing = subscription.billing_enabled === true;
  const renews = subscription.renews !== false;
  const statusInfo =
    billing && status === "activa" && !renews
      ? { tone: "neutral" as const, label: "No se renueva" }
      : (STATUS_TONE[status] ?? { tone: "neutral" as const, label: status });
  const paidUntil = billing && status === "activa" ? subscription.paid_until ?? null : null;
  // Hora de cuando se montó la tarjeta: alcanza para saber si ya venció.
  const [alMontar] = useState(() => Date.now());
  const mountedAt = ahora ?? alMontar;
  const inGrace = paidUntil !== null && new Date(paidUntil).getTime() < mountedAt;
  const blocked = billing && subscription.can_publish === false;
  const blockedText =
    status === "vencida"
      ? "Tu plan venció. Pagá el mes para volver a publicar turnos."
      : status === "cancelada"
        ? "Tu plan está cancelado. Pagá un mes para volver a publicar turnos."
        : "Para publicar turnos, pagá tu primer mes.";

  const unlimited = max_turnos_mes === null;
  const remaining = unlimited ? null : Math.max(max_turnos_mes - turnos_usados_mes, 0);
  const pct = unlimited ? 0 : Math.min((turnos_usados_mes / Math.max(max_turnos_mes, 1)) * 100, 100);
  // Con el tope sin exigir (la beta, G11) el uso se cuenta pero no hay barra,
  // ni «casi al límite», ni «alcanzaste el límite», ni oferta de cambiar de plan.
  const conTope = limiteExigido(subscription);
  // Una sola fuente para qué acciones se piden: la pantalla la usa también,
  // para que haya un solo botón ámbar (`accionesDelPlanActual`).
  const acciones = accionesDelPlanActual(subscription, mountedAt, Boolean(onPay));
  const atLimit = acciones.alLimite;
  const nearLimit = acciones.cercaDelLimite;

  const avisoPagar =
    acciones.pagar && onPay ? (
      <div
        className={
          enTarjetas
            ? "flex flex-col gap-3 rounded-2xl bg-warning-tint p-3.5 ring-1 ring-warning/20 sm:flex-row sm:items-center sm:justify-between"
            : "mt-4 flex flex-col gap-3 rounded-2xl bg-warning-tint p-3.5 ring-1 ring-warning/20 lg:col-span-3 lg:row-start-4"
        }
      >
        <p className="flex items-start gap-2 text-sm font-semibold text-warning-text">
          <AlertTriangleIcon size={16} className="mt-0.5 shrink-0" />
          {blocked ? blockedText : "Pagá el mes que viene para no cortar la publicación."}
        </p>
        <Button size="sm" onClick={onPay}>
          Pagar el mes
        </Button>
      </div>
    ) : null;

  const avisoLimite =
    atLimit || nearLimit ? (
      <div
        className={`flex flex-col gap-3 rounded-2xl p-3.5 ring-1 ${
          enTarjetas ? "sm:flex-row sm:items-center sm:justify-between" : "mt-4 lg:col-span-3 lg:row-start-5"
        } ${atLimit ? "bg-danger-tint ring-danger/20" : "bg-warning-tint ring-warning/20"}`}
      >
        <p
          className={`flex items-start gap-2 text-sm font-semibold ${
            atLimit ? "text-danger-text" : "text-warning-text"
          }`}
        >
          <AlertTriangleIcon size={16} className="mt-0.5 shrink-0" />
          {atLimit
            ? "Alcanzaste el límite de turnos de tu plan este mes."
            : `Te quedan ${remaining} ${remaining === 1 ? "turno" : "turnos"} este mes.`}
        </p>
        {/* Con «Pagar el mes» a la vista, ése es el ámbar. */}
        <Button size="sm" variant={acciones.pagar || ambarArriba ? "surface" : "primary"} onClick={onUpgrade}>
          Mejorá tu plan
        </Button>
      </div>
    ) : null;

  const textoUso = !conTope
    ? usoSinTopeText(turnos_usados_mes)
    : unlimited
      ? "Turnos ilimitados este mes"
      : `${turnos_usados_mes} de ${plural(max_turnos_mes, "turno completado", "turnos completados")} este mes`;

  const textoPagado = paidUntil
    ? inGrace
      ? `Venció el ${formatShiftDate(paidUntil)}. Tenés 3 días de gracia para pagar.`
      : renews
        ? `Pagado hasta el ${formatShiftDate(paidUntil)}.`
        : `Activo hasta el ${formatShiftDate(paidUntil)}. Después no se renueva.`
    : null;

  if (enTarjetas) {
    // El uso: el número grande y, al lado en el texto, lo que cuenta («3
    // turnos completados este mes»). Sin número («Turnos ilimitados este mes»),
    // la frase sola.
    const uso = /^(\d+) (.*)$/.exec(textoUso);
    const claseEstado = {
      primary: "pastilla-compu-hondo",
      secondary: "pastilla-compu-ok",
      danger: "pastilla-compu-urg",
      neutral: "",
    }[statusInfo.tone];
    return (
      <>
        <div className="tarjeta-compu tarjeta-protagonista lg:col-span-8">
          <div className="tarjeta-compu-cabeza !mb-0">
            <p className="tarjeta-compu-titulo">Tu plan</p>
            <span className={`pastilla-compu ${claseEstado}`}>{statusInfo.label}</span>
          </div>
          <h2 className="protagonista-titulo">{planName}</h2>
          <p className="text-fila text-ink-soft">{formatArs(price_ars)}/mes</p>
          {textoPagado && <p className="mt-3 text-body text-ink-soft">{textoPagado}</p>}
          {!conTope && (
            <div className="protagonista-pie">
              <p className="text-fila text-ink-soft">{BETA_SIN_TOPE_TEXT}</p>
            </div>
          )}
          {(avisoPagar || avisoLimite) && (
            <div className="mt-5 flex flex-col gap-3">
              {avisoPagar}
              {avisoLimite}
            </div>
          )}
        </div>
        <div className="tarjeta-compu lg:col-span-4">
          <div className="tarjeta-compu-cabeza !mb-0">
            <p className="tarjeta-compu-titulo">Este mes</p>
          </div>
          {uso ? (
            <p>
              <span className="indicador-compu-numero block">{uso[1]}</span>{" "}
              <span className="indicador-compu-etiqueta block">{uso[2]}</span>
            </p>
          ) : (
            <p className="indicador-compu-etiqueta mt-4 text-xl font-semibold text-ink">{textoUso}</p>
          )}
          {conTope && !unlimited && (
            <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-surface">
              <div
                className={`h-full rounded-full transition-all ${atLimit ? "bg-danger" : "bg-[color:var(--focus-ring)]"}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          )}
        </div>
      </>
    );
  }

  return (
    <Card className="tarjeta-suave p-5 ring-0 lg:grid lg:grid-cols-3 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-6 lg:p-6 2xl:gap-x-8">
      <div className="flex items-start justify-between gap-3 lg:contents">
        <div className="lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <p className="text-caption font-semibold text-ink-soft">Tu plan</p>
          <h2 className="mt-0.5 text-xl font-extrabold text-ink">{planName}</h2>
          <p className="mt-0.5 text-sm text-ink-soft">{formatArs(price_ars)}/mes</p>
        </div>
        <Badge tone={statusInfo.tone} className="lg:col-start-3 lg:row-start-1 lg:justify-self-start">
          {statusInfo.label}
        </Badge>
      </div>

      {textoPagado && (
        <p className="mt-3 text-sm text-ink/70 lg:col-start-1 lg:row-start-3 lg:mt-2">{textoPagado}</p>
      )}

      {avisoPagar}

      <div className="mt-4 lg:contents">
        <div className="flex items-center justify-between text-sm lg:col-start-2 lg:row-start-1 lg:pt-1">
          <span className="font-semibold text-ink/70">
            {textoUso}
          </span>
        </div>
        {!conTope && <p className="mt-1 text-sm text-ink-soft lg:col-start-3 lg:row-start-2 lg:mt-2">{BETA_SIN_TOPE_TEXT}</p>}
        {conTope && !unlimited && (
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface lg:col-start-2 lg:row-start-2">
            <div
              className={`h-full rounded-full transition-all ${atLimit ? "bg-danger" : "bg-[color:var(--focus-ring)]"}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
      </div>

      {avisoLimite}
    </Card>
  );
}
