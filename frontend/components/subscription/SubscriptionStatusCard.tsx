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
 */
export default function SubscriptionStatusCard({
  subscription,
  planName,
  onUpgrade,
  onPay,
  ahora,
  ambarArriba = false,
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

  return (
    <Card className="tarjeta-suave p-5 ring-0">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-caption font-semibold text-ink-soft">Tu plan</p>
          <h2 className="mt-0.5 text-xl font-extrabold text-ink">{planName}</h2>
          <p className="mt-0.5 text-sm text-ink-soft">{formatArs(price_ars)}/mes</p>
        </div>
        <Badge tone={statusInfo.tone}>{statusInfo.label}</Badge>
      </div>

      {paidUntil && (
        <p className="mt-3 text-sm text-ink/70">
          {inGrace
            ? `Venció el ${formatShiftDate(paidUntil)}. Tenés 3 días de gracia para pagar.`
            : renews
              ? `Pagado hasta el ${formatShiftDate(paidUntil)}.`
              : `Activo hasta el ${formatShiftDate(paidUntil)}. Después no se renueva.`}
        </p>
      )}

      {acciones.pagar && onPay && (
        <div className="mt-4 flex flex-col gap-3 rounded-2xl bg-warning-tint p-3.5 ring-1 ring-warning/20">
          <p className="flex items-start gap-2 text-sm font-semibold text-warning-text">
            <AlertTriangleIcon size={16} className="mt-0.5 shrink-0" />
            {blocked ? blockedText : "Pagá el mes que viene para no cortar la publicación."}
          </p>
          <Button size="sm" onClick={onPay}>
            Pagar el mes
          </Button>
        </div>
      )}

      <div className="mt-4">
        <div className="flex items-center justify-between text-sm">
          <span className="font-semibold text-ink/70">
            {!conTope
              ? usoSinTopeText(turnos_usados_mes)
              : unlimited
                ? "Turnos ilimitados este mes"
                : `${turnos_usados_mes} de ${plural(max_turnos_mes, "turno usado", "turnos usados")}`}
          </span>
        </div>
        {!conTope && <p className="mt-1 text-sm text-ink-soft">{BETA_SIN_TOPE_TEXT}</p>}
        {conTope && !unlimited && (
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface">
            <div
              className={`h-full rounded-full transition-all ${atLimit ? "bg-danger" : "bg-[color:var(--focus-ring)]"}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
      </div>

      {(atLimit || nearLimit) && (
        <div
          className={`mt-4 flex flex-col gap-3 rounded-2xl p-3.5 ring-1 ${
            atLimit ? "bg-danger-tint ring-danger/20" : "bg-warning-tint ring-warning/20"
          }`}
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
      )}
    </Card>
  );
}
