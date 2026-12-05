"use client";

import { SubscriptionPlan } from "@/lib/types";
import { formatArs } from "@/lib/format";
import { Badge, Button, Card } from "@/components/ui";
import { CheckIcon, SparklesIcon } from "@/components/icons";

/**
 * Tarjeta de un plan en la pantalla de planes (ADR-0005, Fase 1). Marca el
 * plan actual y decide la etiqueta del botón: "Mejorá tu plan" si el destino
 * es más caro que el actual, "Elegí este plan" en cualquier otro cambio.
 */
export default function PlanCard({
  plan,
  isCurrent,
  currentPriceArs,
  onSelect,
  busy,
  payLabel,
  sinAcento = false,
  enTarjetas = false,
}: {
  plan: SubscriptionPlan;
  isCurrent: boolean;
  currentPriceArs: number;
  onSelect: () => void;
  busy: boolean;
  /** Cobro prendido (ADR-0022): el plan actual se puede pagar (o renovar)
   * desde su tarjeta con esta etiqueta. Sin esto queda "Plan actual". */
  payLabel?: string;
  /** Con el aviso del plan elegido en la landing arriba (`PlanElegidoAviso`),
   * ése es el único ámbar: "Mejorá tu plan" pasa a botón sin acento. */
  sinAcento?: boolean;
  /** ADR-0033 (2026-12-05, la compu desde `lg`): la tarjeta de la familia
   *  (`.tarjeta-compu`) con el plan actual marcado por un anillo azul hondo, y
   *  los botones de la compu al pie. Mismos textos y mismas acciones. */
  enTarjetas?: boolean;
}) {
  const priceArs = typeof plan.price_ars === "string" ? Number(plan.price_ars) : plan.price_ars;
  const isUpgrade = priceArs > currentPriceArs;
  const acento = isUpgrade && !sinAcento;

  if (enTarjetas) {
    const topeTexto =
      plan.max_turnos_mes === null
        ? "Turnos ilimitados por mes"
        : `Hasta ${plan.max_turnos_mes} ${plan.max_turnos_mes === 1 ? "turno" : "turnos"} por mes`;
    return (
      <div className={`tarjeta-compu flex flex-col ${isCurrent ? "tarjeta-compu-actual" : ""}`}>
        {/* Alto fijo: con o sin la pastilla, los tres nombres quedan a la misma altura. */}
        <div className="tarjeta-compu-cabeza min-h-7 !mb-0">
          <h3 className="tarjeta-compu-titulo">{plan.name}</h3>
          {isCurrent && <span className="pastilla-compu pastilla-compu-hondo">Tu plan actual</span>}
        </div>
        <p className="flex items-baseline gap-1.5">
          <span className="indicador-compu-numero">{formatArs(priceArs)}</span>
          <span className="text-fila font-medium text-ink-soft">/mes</span>
        </p>
        <p className="mt-3 text-fila font-semibold text-ink">{topeTexto}</p>
        <ul className="mt-5 flex flex-1 flex-col gap-2.5 border-t border-line pt-5">
          {plan.features.map((feature) => (
            <li key={feature} className="flex items-start gap-2 text-fila text-ink-soft">
              <CheckIcon size={16} className="mt-0.5 shrink-0 text-success-text" />
              {feature}
            </li>
          ))}
        </ul>
        <div className="mt-6">
          {isCurrent && payLabel ? (
            <Button fullWidth variant="surface" className="boton-compu boton-compu-sec" loading={busy} disabled={busy} onClick={onSelect}>
              {payLabel}
            </Button>
          ) : isCurrent ? (
            <Button fullWidth variant="surface" className="boton-compu boton-compu-sec" disabled>
              Plan actual
            </Button>
          ) : (
            <Button
              fullWidth
              variant={acento ? "primary" : "surface"}
              className={acento ? "boton-compu boton-compu-ambar" : "boton-compu boton-compu-sec"}
              leftIcon={acento ? <SparklesIcon size={16} /> : undefined}
              loading={busy}
              disabled={busy}
              onClick={onSelect}
            >
              {isUpgrade ? "Mejorá tu plan" : "Elegí este plan"}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <Card className="tarjeta-suave flex flex-col p-5 ring-0">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-lg font-extrabold text-ink">{plan.name}</h3>
        {/* Un solo indicador del plan actual (la etiqueta) y en neutro: el ámbar
            de la pantalla es el botón de acción y el azul, el plan elegido. */}
        {isCurrent && <Badge tone="neutral">Tu plan actual</Badge>}
      </div>

      <p className="mt-2 flex items-baseline gap-1">
        <span className="text-3xl font-extrabold text-ink">{formatArs(priceArs)}</span>
        <span className="text-sm font-medium text-ink-soft">/mes</span>
      </p>

      <p className="mt-1 text-sm font-semibold text-ink-soft">
        {plan.max_turnos_mes === null
          ? "Turnos ilimitados por mes"
          : `Hasta ${plan.max_turnos_mes} ${plan.max_turnos_mes === 1 ? "turno" : "turnos"} por mes`}
      </p>

      <ul className="mt-4 flex flex-1 flex-col gap-2">
        {plan.features.map((feature) => (
          <li key={feature} className="flex items-start gap-2 text-sm text-ink-soft">
            <CheckIcon size={16} className="mt-0.5 shrink-0 text-success-text" />
            {feature}
          </li>
        ))}
      </ul>

      <div className="mt-5">
        {isCurrent && payLabel ? (
          // Secundario: el ámbar de la pantalla es "Mejorá tu plan" o el
          // "Pagar el mes" del aviso de arriba (un solo acento por pantalla).
          <Button fullWidth variant="surface" loading={busy} disabled={busy} onClick={onSelect}>
            {payLabel}
          </Button>
        ) : isCurrent ? (
          <Button fullWidth variant="surface" disabled>
            Plan actual
          </Button>
        ) : (
          <Button
            fullWidth
            variant={acento ? "primary" : "surface"}
            leftIcon={acento ? <SparklesIcon size={16} /> : undefined}
            loading={busy}
            disabled={busy}
            onClick={onSelect}
          >
            {isUpgrade ? "Mejorá tu plan" : "Elegí este plan"}
          </Button>
        )}
      </div>
    </Card>
  );
}
