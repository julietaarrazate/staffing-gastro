"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useRequireAuth } from "@/lib/use-require-auth";
import { useIdempotencyKeys } from "@/lib/idempotency";
import { Subscription, SubscriptionPlan } from "@/lib/types";
import { formatArs } from "@/lib/format";
import { useLiveRefresh } from "@/lib/live-refresh";
import { useEsCompu } from "@/lib/use-es-compu";
import {
  accionesDelPlanActual,
  endOfArgentinaDay,
  formatPlainDate,
  limiteExigido,
  paymentReturnMessage,
  planDestacado,
} from "@/lib/subscription";
import { planValido } from "@/lib/plan-elegido";
import SubscriptionStatusCard from "@/components/subscription/SubscriptionStatusCard";
import PlanCard from "@/components/subscription/PlanCard";
import { SubpaginaSuave } from "@/components/profile/ProfileParts";
import PlanElegidoAviso, { type EstadoPlanElegido } from "@/components/subscription/PlanElegidoAviso";
import { CardSkeletons, ErrorBanner, Modal, Button, Card, useToast } from "@/components/ui";

type SubscribeResponse = { plan_code: string; status: string; checkout_url: string | null };

/** Qué acción del cobro (ADR-0022) está esperando confirmación. */
type PendingAction = "baja" | "arrepentimiento" | null;

const RETURN_TONE = {
  ok: "bg-success-tint text-success-text ring-success/20",
  pending: "bg-warning-tint text-warning-text ring-warning/20",
  error: "bg-danger-tint text-danger-text ring-danger/20",
} as const;

/**
 * "Mi plan" del comercio (ADR-0005 Fase 1; cobro real en ADR-0022). Junta el
 * estado de la suscripción (`GET /subscription`) con el catálogo
 * (`GET /subscription/plans`).
 *
 * Con el cobro de Mercado Pago apagado (`billing_enabled: false`) se ve como
 * en la beta: cambiar de plan es inmediato. Con el cobro prendido, elegir o
 * renovar un plan lleva a Checkout Pro (un pago por mes, sin débito
 * automático) y al volver (`?pago=ok|pendiente|error`) se muestra qué pasó.
 * Ahí aparecen también "Dar de baja" y "Arrepentirme".
 *
 * `?plan=<code>` (desde el 2026-10-30): el comercio llega con el plan que
 * eligió en los precios de la landing, al terminar `/bienvenida`
 * (`lib/plan-elegido.ts`). La tarjeta de ese plan queda resaltada y con el
 * foco, y arriba va `PlanElegidoAviso` con la misma acción de las tarjetas.
 * Sin `plan`, o con uno que no existe, la pantalla es la de siempre.
 */
export default function SubscriptionPage() {
  return (
    <Suspense>
      <SubscriptionContent />
    </Suspense>
  );
}

function SubscriptionContent() {
  const { token } = useRequireAuth({ roles: ["employer"] });
  const toast = useToast();
  const searchParams = useSearchParams();
  // ADR-0033: desde `lg` la pantalla va en tarjetas sobre el lienzo.
  const compu = useEsCompu();
  const returnMessage = paymentReturnMessage(searchParams.get("pago"));
  const planPedido = planValido(searchParams.get("plan"));
  const tarjetaElegidaRef = useRef<HTMLDivElement>(null);
  const yaEnfocada = useRef(false);

  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingPlan, setPendingPlan] = useState<SubscriptionPlan | null>(null);
  const [subscribing, setSubscribing] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [acting, setActing] = useState(false);
  // La hora con la que se decide si el mes ya venció: una sola para la pantalla
  // y la tarjeta, y se renueva cada vez que llega el estado del plan (una
  // pestaña que quedó abierta días no puede seguir diciendo «pagado»).
  const [abiertaEn, setAbiertaEn] = useState(() => Date.now());
  const { keyFor, clear: clearIdempotencyKey } = useIdempotencyKeys();

  // `silent` (G11, BK-898A15047291): al volver a la pestaña o a la red se
  // vuelve a pedir sin esqueleto y, si falla, se deja lo que ya se ve.
  const load = useCallback(
    async (options?: { silent?: boolean }) => {
    if (!token) return;
    const silent = options?.silent === true;
    if (!silent) setLoading(true);
    try {
      const [sub, plansRes] = await Promise.all([
        api.get<Subscription>("/subscription", token),
        api.get<{ plans: SubscriptionPlan[] }>("/subscription/plans", token),
      ]);
      setSubscription(sub);
      setAbiertaEn(Date.now());
      setPlans(plansRes.plans);
      setError(null);
    } catch (err) {
      if (!silent) setError(getErrorMessage(err, "No se pudo cargar tu suscripción"));
    } finally {
      if (!silent) setLoading(false);
    }
    },
    [token]
  );

  useEffect(() => {
    load();
  }, [load]);

  // Al volver de Mercado Pago con el pago aprobado, el webhook suele llegar
  // unos segundos después: se vuelve a leer el estado una vez más.
  const returnTone = returnMessage?.tone;
  useEffect(() => {
    if (returnTone !== "ok" || !token) return;
    const timer = setTimeout(() => {
      api
        .get<Subscription>("/subscription", token)
        .then(setSubscription)
        .catch(() => undefined);
    }, 5000);
    return () => clearTimeout(timer);
  }, [returnTone, token]);

  const billing = subscription?.billing_enabled === true;

  // «Pagado hasta» no queda viejo con la pestaña abierta. En pausa mientras
  // haya un diálogo o una acción de pago en curso.
  useLiveRefresh(load, {
    paused: loading || subscribing || acting || pendingPlan !== null || pendingAction !== null,
  });

  async function confirmSubscribe() {
    if (!token || !pendingPlan) return;
    setSubscribing(true);
    try {
      // Idempotencia (product/IDEMPOTENCIA_SPEC.md): mismo intento (mismo
      // plan elegido) reusa la key hasta que la suscripción termine bien.
      const res = await api.post<SubscribeResponse>(
        "/subscription/subscribe",
        { plan_code: pendingPlan.code },
        token,
        undefined,
        keyFor(pendingPlan.code)
      );
      clearIdempotencyKey(pendingPlan.code);
      if (res.checkout_url) {
        window.location.href = res.checkout_url;
        return;
      }
      toast(billing ? "Plan actualizado" : `Listo: estás en el plan ${pendingPlan.name}. Durante la beta no se cobra.`);
      setPendingPlan(null);
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "No se pudo cambiar de plan", "error");
    } finally {
      setSubscribing(false);
    }
  }

  async function confirmAction() {
    if (!token || !pendingAction) return;
    setActing(true);
    const path = pendingAction === "baja" ? "/subscription/cancel-renewal" : "/subscription/withdraw";
    try {
      const updated = await api.post<Subscription>(path, {}, token);
      setSubscription(updated);
      setAbiertaEn(Date.now());
      toast(
        pendingAction === "baja"
          ? "Listo, tu plan no se va a renovar"
          : "Cancelamos tu plan y pedimos la devolución del pago"
      );
      setPendingAction(null);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "No se pudo completar la acción", "error");
      // El servidor rechazó: el plan o el plazo ya cambiaron. Se cierra el
      // diálogo y se relee para que la tarjeta deje de ofrecer lo que ya no se
      // puede (VIE-05). Un corte de red no: ahí conviene poder reintentar.
      if (err instanceof ApiError) {
        setPendingAction(null);
        void load({ silent: true });
      }
    } finally {
      setActing(false);
    }
  }

  const currentPlan = subscription ? plans.find((p) => p.code === subscription.plan_code) : undefined;
  const currentPriceArs = subscription
    ? typeof subscription.price_ars === "string"
      ? Number(subscription.price_ars)
      : subscription.price_ars
    : 0;
  const paidAndActive =
    billing &&
    subscription?.status === "activa" &&
    !!subscription.paid_until &&
    subscription.can_publish !== false;
  const currentPayLabel = billing ? (paidAndActive ? "Pagar 30 días más" : "Pagar el mes") : undefined;
  const canCancelRenewal = paidAndActive && subscription?.renews !== false;
  const serverWithdrawalUntil = billing ? (subscription?.withdrawal_until ?? null) : null;
  // El plazo no se queda en pantalla con la pestaña abierta: se apaga solo al
  // terminar el último día (VIE-05). `now` se refresca al vencer y al volver a
  // primer plano.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!serverWithdrawalUntil) return;
    const expiresAt = endOfArgentinaDay(serverWithdrawalUntil);
    if (expiresAt === null) return;
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(remaining + 50, 2 ** 31 - 1));
    const onVisible = () => {
      if (document.visibilityState === "visible") setNow(Date.now());
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [serverWithdrawalUntil]);
  const withdrawalExpiresAt = serverWithdrawalUntil ? endOfArgentinaDay(serverWithdrawalUntil) : null;
  const withdrawalUntil =
    serverWithdrawalUntil && !(withdrawalExpiresAt !== null && withdrawalExpiresAt <= now)
      ? serverWithdrawalUntil
      : null;

  // El plan elegido en la landing, si existe en el catálogo que contestó la API.
  const elegido = planPedido ? plans.find((p) => p.code === planPedido) : undefined;
  const estadoElegido: EstadoPlanElegido | null = !elegido
    ? null
    : elegido.code !== subscription?.plan_code
      ? "elegir"
      : billing && !paidAndActive
        ? "pagar"
        : "listo";
  // Mientras el aviso tenga botón, es la única acción en ámbar: el "Pagar el
  // mes" del estado del plan se esconde (pagaría el plan actual, no el que
  // eligió) y las tarjetas pasan a botones sin acento.
  const avisoConAccion = estadoElegido === "elegir" || estadoElegido === "pagar";
  // Un solo ámbar en la pantalla (Julieta, 2026-11-21): el aviso del plan
  // elegido, o lo que pida la tarjeta del plan actual (pagar el mes, mejorar
  // al llegar al límite) y, si arriba no hay nada, el plan siguiente al actual.
  const puedePagar = Boolean(billing && currentPlan && !avisoConAccion);
  const accionesActual = subscription ? accionesDelPlanActual(subscription, abiertaEn, puedePagar) : null;
  const destacado = planDestacado(
    plans,
    currentPriceArs,
    avisoConAccion || Boolean(accionesActual && (accionesActual.pagar || accionesActual.alLimite || accionesActual.cercaDelLimite)),
    subscription?.plan_code ?? null
  );

  // Una sola vez, cuando ya están las tarjetas: el foco va a la del plan
  // elegido. Sin mover la pantalla, para que el aviso de arriba (con la
  // acción) siga a la vista; quien navega con teclado o lector arranca ahí.
  const hayTarjetaElegida = !loading && !error && !!elegido;
  useEffect(() => {
    if (!hayTarjetaElegida || yaEnfocada.current) return;
    yaEnfocada.current = true;
    tarjetaElegidaRef.current?.focus({ preventScroll: true });
  }, [hayTarjetaElegida]);

  return (
    // Con la dirección suave (ADR-0028, 2026-11-21; sin maqueta): el cielo
    // corto con el título y la vuelta al perfil, y la hoja con el plan, los
    // planes y la baja. Los textos, los precios y las acciones no cambian.
    // `ancha`: cielo de franja y hoja de la grilla (ADR-0032). Revisión del
    // 2026-11-30 (R3, bordes compartidos): desde `lg` «Tu plan» es una franja
    // a todo el ancho de la hoja y los tres planes, de 4 columnas cada uno,
    // ocupan el mismo ancho (sus bordes coinciden con los de la franja); el
    // aviso del plan elegido va arriba, del mismo ancho, y la baja debajo en
    // ancho de lectura. Sin la vuelta en la compu: Mi plan está en la barra.
    // ADR-0033 (2026-12-05, maqueta `docs/design-system/propuestas/compu-tarjetas/
    // miplan.html`): desde `lg` es el lienzo con el título de una fila (sin
    // cielo ni hoja) y todo va en tarjetas: «Tu plan» (8 columnas) y «Este mes»
    // (4), los tres planes de 4 columnas con los botones al pie y la baja a todo
    // el ancho. Textos, precios y acciones son los de siempre; la tablet y el
    // celular no cambian.
    <SubpaginaSuave title="Mi plan" bajada="Gestioná la suscripción de tu comercio a Oído." ancha enBarra tarjetas>
      {returnMessage && (
        <div role="status" className={`mb-5 md:max-w-[var(--app-reading)] lg:max-w-none rounded-[20px] p-4 ring-1 ${RETURN_TONE[returnMessage.tone]}`}>
          <p className="text-sm font-bold">{returnMessage.title}</p>
          <p className="mt-0.5 text-sm">{returnMessage.text}</p>
        </div>
      )}

      {loading && <CardSkeletons count={2} />}
      {error && <ErrorBanner message={error} onRetry={() => load()} />}

      {!loading && !error && subscription && (
        <>
          {elegido && estadoElegido && (
            <div className="md:max-w-[var(--app-reading)] lg:max-w-none">
            <PlanElegidoAviso
              plan={elegido}
              estado={estadoElegido}
              billing={billing}
              busy={subscribing && pendingPlan?.code === elegido.code}
              onActivar={() => setPendingPlan(elegido)}
            />
            </div>
          )}

          <div data-testid="plan-franja" className={`md:max-w-[var(--app-reading)] lg:max-w-none ${compu ? "grilla-compu" : ""}`}>
            <SubscriptionStatusCard
              subscription={subscription}
              planName={currentPlan?.name ?? subscription.plan_code}
              onUpgrade={() => {
                const el = document.getElementById("planes");
                el?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
              onPay={billing && currentPlan && !avisoConAccion ? () => setPendingPlan(currentPlan) : undefined}
              ahora={abiertaEn}
              ambarArriba={avisoConAccion}
              enTarjetas={compu}
            />
          </div>

          <div id="planes" className={`${compu ? "mt-10" : "mt-8"} scroll-mt-[calc(var(--chrome-top)+1rem)]`}>
            <h2 className="titulo-seccion text-ink">Planes disponibles</h2>
            <p className="mt-0.5 max-w-[68ch] text-sm text-ink-soft">
              {billing
                ? "Pagás mes a mes con Mercado Pago, sin débito automático. Cuenta cada turno que se completa con alguien, no los que publicás."
                : limiteExigido(subscription)
                  ? "El plan pone el tope de turnos completados por mes. Publicar no lo gasta: cuenta cada turno que se completa con alguien."
                  : "Durante la beta no hay tope de turnos. Cuando empiece el cobro, el plan va a contar los turnos completados con alguien, no los publicados."}
            </p>
            <div
              data-testid="planes-grilla"
              className={`mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 ${compu ? "lg:gap-5" : "lg:gap-6 2xl:gap-8"}`}
            >
              {plans.map((plan) => {
                const card = (
                  <PlanCard
                    key={plan.code}
                    plan={plan}
                    isCurrent={plan.code === subscription.plan_code}
                    currentPriceArs={currentPriceArs}
                    busy={subscribing && pendingPlan?.code === plan.code}
                    onSelect={() => setPendingPlan(plan)}
                    payLabel={plan.code === subscription.plan_code ? currentPayLabel : undefined}
                    sinAcento={plan.code !== destacado}
                    enTarjetas={compu}
                  />
                );
                if (plan.code !== elegido?.code) return card;
                // La elegida: borde azul hondo (celeste en oscuro) que queda
                // aunque el foco se vaya, y el foco del teclado en ella.
                return (
                  <div
                    key={plan.code}
                    ref={tarjetaElegidaRef}
                    tabIndex={-1}
                    data-plan-elegido={plan.code}
                    aria-label={`Plan ${plan.name}, el que elegiste`}
                    role="group"
                    className="grid rounded-[20px] outline-2 outline-offset-4 outline-[color:var(--focus-ring)] outline-solid"
                  >
                    {card}
                  </div>
                );
              })}
            </div>
          </div>

          {billing && (canCancelRenewal || withdrawalUntil) && (
            <Card
              className={compu ? "tarjeta-compu mt-5" : "tarjeta-suave mt-8 p-5 ring-0 md:max-w-[var(--app-reading)]"}
            >
              <h2 className={compu ? "tarjeta-compu-titulo" : "text-base font-extrabold text-ink"}>Baja y arrepentimiento</h2>
              <div className="mt-3 flex flex-col gap-4">
                {canCancelRenewal && (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-sm text-ink-soft">
                      Si das de baja, no te recordamos más el pago y tu plan sigue hasta el final del mes ya
                      pagado.
                    </p>
                    <Button size="sm" variant="surface" className={compu ? "boton-compu boton-compu-chico boton-compu-sec" : undefined} onClick={() => setPendingAction("baja")}>
                      Dar de baja
                    </Button>
                  </div>
                )}
                {withdrawalUntil && (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-sm text-ink-soft">
                      Tenés hasta el {formatPlainDate(withdrawalUntil)} para arrepentirte de tu primer mes: te
                      devolvemos todo lo pagado.
                    </p>
                    <Button size="sm" variant="surface" className={compu ? "boton-compu boton-compu-chico boton-compu-sec" : undefined} onClick={() => setPendingAction("arrepentimiento")}>
                      Arrepentirme
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          )}
        </>
      )}

      <Modal
        open={pendingPlan !== null}
        onClose={() => !subscribing && setPendingPlan(null)}
        title={billing ? "Pagá con Mercado Pago" : "Confirmá el cambio de plan"}
      >
        {pendingPlan && (
          <div className="flex flex-col gap-4">
            {billing ? (
              <>
                <p className="text-sm text-ink-soft">
                  Vas a pagar <strong>{formatArs(pendingPlan.price_ars)}</strong> por 30 días del plan{" "}
                  <strong>{pendingPlan.name}</strong>.
                </p>
                <p className="text-sm text-ink-soft">
                  En la compu te mostramos un QR para escanear con la app de Mercado Pago; en el celular se abre
                  la app. Podés pagar con dinero en cuenta, débito o transferencia. No es un débito automático:
                  cuando se acerque el vencimiento te avisamos para pagar de nuevo.
                </p>
              </>
            ) : (
              // Sin cobro (beta) el cambio no cuesta nada, y se dice: antes decía
              // «por $20.000/mes» y el comercio creía que le iban a cobrar
              // (recorrida previa a la beta, 2026-12-19). Igual que /precios:
              // sin comisión y sin cobro hasta que se anuncien los planes.
              <>
                <p className="text-sm text-ink-soft">
                  ¿Pasás al plan <strong>{pendingPlan.name}</strong>? Durante la beta no se cobra nada.
                </p>
                <p className="text-sm text-ink-soft">
                  Antes de que empiece el cobro te avisamos, y ahí elegís si seguís.
                </p>
              </>
            )}
            <div className="flex flex-col gap-2">
              <Button fullWidth loading={subscribing} disabled={subscribing} onClick={confirmSubscribe}>
                {billing ? "Ir a Mercado Pago" : "Confirmar"}
              </Button>
              <Button
                fullWidth
                variant="surface"
                disabled={subscribing}
                onClick={() => setPendingPlan(null)}
              >
                Cancelar
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={pendingAction !== null}
        onClose={() => !acting && setPendingAction(null)}
        title={pendingAction === "baja" ? "¿Dar de baja tu plan?" : "¿Te arrepentís del plan?"}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ink-soft">
            {pendingAction === "baja"
              ? "Tu plan sigue activo hasta el final del mes que ya pagaste. Después no se renueva y no te pedimos más pagos. Podés volver a pagar cuando quieras."
              : "Cancelamos tu plan ahora mismo y le pedimos a Mercado Pago que te devuelva todo lo pagado. La devolución puede tardar unos días en verse en tu cuenta."}
          </p>
          <div className="flex flex-col gap-2">
            <Button
              fullWidth
              variant={pendingAction === "arrepentimiento" ? "danger" : "surface"}
              loading={acting}
              disabled={acting}
              onClick={confirmAction}
            >
              {pendingAction === "baja" ? "Sí, dar de baja" : "Sí, quiero la devolución"}
            </Button>
            <Button fullWidth variant="ghost" disabled={acting} onClick={() => setPendingAction(null)}>
              Volver
            </Button>
          </div>
        </div>
      </Modal>
    </SubpaginaSuave>
  );
}
