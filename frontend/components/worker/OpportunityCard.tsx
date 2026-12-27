"use client";

import { textoPostularse } from "@/components/worker/ConfirmarPuedoIr";
import Link from "next/link";
import { useState } from "react";
import { SKILL_LABELS, Shift } from "@/lib/types";
import { SKILL_ACCENT, heroInk } from "@/lib/skill-style";
import { formatMoney, payPerHour, payView } from "@/lib/pay";
import { Avatar, Badge, PortadaCielo } from "@/components/ui";
import { CheckIcon, ClockIcon, CloseIcon, FlameIcon, MapPinIcon, NavigationIcon, ShareIcon, ShieldIcon } from "@/components/icons";
import { shareShift } from "@/lib/shift-share";
import { formatDuration, formatShiftWhenLive, shiftDurationMinutes } from "@/lib/datetime";
import { cldThumb } from "@/lib/cloudinary";
import { Button } from "@/components/ui";
import SaveShiftButton from "@/components/worker/SaveShiftButton";
import { shiftHeroPhoto } from "@/lib/company-photo";
import { formatDistance } from "@/lib/format";

/**
 * Tarjeta grande de oportunidad (DS v2, foto-first): foto real
 * del local como hero, cuerpo blanco con los datos y un chip de ícono con
 * acento sobrio por rubro. Si no hay foto, hero limpio con el tinte del rubro.
 */
export default function OpportunityCard({
  shift,
  distanceKm,
  onApply,
  onPass,
  applying = false,
  locked = false,
  applied = false,
  ofrecido = false,
  shareable = false,
  acento = true,
  compacta = false,
  compu = false,
  preview = false,
  href,
}: {
  shift: Shift;
  /** Distancia desde donde está parado el trabajador (ver current-location). */
  distanceKm?: number | null;
  /** Grilla de escritorio (feed/page.tsx, md+): decidir sin el gesto de
   *  swipe, que no tiene sentido con mouse. En el mazo mobile (SwipeDeck) y
   *  en la landing (components/landing) se omiten y la
   *  fila no se renderiza. */
  onApply?: () => void;
  onPass?: () => void;
  applying?: boolean;
  /** La pantalla está asentándose tras una acción (`useTapGuard`): los
   *  botones se ven deshabilitados, sin el giro de «enviando». */
  locked?: boolean;
  /** Ya se postuló desde esta tarjeta: queda en su lugar, marcada
   *  «Postulado», en vez de desaparecer y correr las demás bajo el dedo. */
  applied?: boolean;
  /** Con `applied`: se ofreció para ya (carril urgente), no sólo se postuló. */
  ofrecido?: boolean;
  /** Botón "Compartir" al lado de "Cómo llegar", para pasarle el turno a un
   *  colega (Web Share nativo en el celu, `wa.me` de respaldo). Sólo en las
   *  grillas (`/buscar`, feed de escritorio), donde la tarjeta tiene alto
   *  fijo y sobra lugar; en el mazo mobile no, porque ahí cada píxel del
   *  cuerpo compite con "Cómo llegar" (ver más abajo). */
  shareable?: boolean;
  /** «Postularme» en ámbar (por defecto). En la grilla de escritorio sólo la
   *  primera tarjeta lo lleva (un solo ámbar por pantalla, como en `/buscar`):
   *  las demás pasan `acento={false}` y van en azul hondo (`.boton-hondo`). */
  acento?: boolean;
  /** La tarjeta baja de la compu (ADR-0032, Inicio en grilla): una banda de
   *  cielo de 112 px con el local y guardar, y el puesto en letra de título
   *  debajo, junto al pago. Sólo la pasa la grilla de `/feed` desde `md`. */
  compacta?: boolean;
  /** La compu en tarjetas (ADR-0033, desde `lg`, maqueta
   *  `compu-tarjetas/inicio-trabajador.html`): la misma oportunidad como tarjeta
   *  blanca sobre el lienzo, sin banda de cielo — etiqueta del local, «Urgente»
   *  y guardar arriba; puesto, zona y distancia; pago grande; horario; pastillas;
   *  y la fila de acciones. Mismos datos, mismos manejadores y mismo link. */
  compu?: boolean;
  /** Como imagen (la landing): el puesto va como texto y no como `h2`, y el
   *  comercio sin link, así los buscadores no leen títulos ni links de un
   *  turno de ejemplo. */
  preview?: boolean;
  /** Si viene, la tarjeta entera lleva al detalle (`/turno/[id]`) con un link
   *  real, estirado sobre toda la tarjeta (`absolute inset-0`), así se llega
   *  con Tab y Enter y lo leen los lectores de pantalla. Lo
   *  interno (comercio, guardar, cómo llegar, compartir, postularme) queda
   *  por encima (`z-10`) y no navega. Lo pasan las grillas de escritorio
   *  (`/feed`, `/buscar`); el mazo mobile (`SwipeDeck`) abre el detalle por su
   *  cuenta, con el gesto, y la landing no lleva link. */
  href?: string;
}) {
  const { Icon } = SKILL_ACCENT[shift.position];
  const Title = preview ? "p" : "h2";
  const [broken, setBroken] = useState(false);
  const heroPhoto = shiftHeroPhoto(shift);
  const hasPhoto = Boolean(heroPhoto) && !broken;
  // Sin foto la portada es el cielo (`PortadaCielo`): la letra va en su tinta
  // (tinta de día, blanco de noche), no en la del tono por rubro.
  const ink = hasPhoto
    ? heroInk(shift.position, true)
    : { strong: "portada-tinta", soft: "portada-tinta", softer: "portada-tinta" };
  const minutes = shiftDurationMinutes(shift.start_at, shift.end_at);
  const perHour = payPerHour(shift);
  const pay = payView(shift);
  const hasDirections = shift.latitude != null && shift.longitude != null;
  // Las dos acciones de ícono (compacta y compu): un solo manejador cada una.
  const comoLlegar = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    window.open(
      `https://www.google.com/maps/dir/?api=1&destination=${shift.latitude},${shift.longitude}`,
      "_blank",
      "noopener,noreferrer"
    );
  };
  const compartir = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    shareShift(shift, `${window.location.origin}/turno/${shift.id}`);
  };

  if (compu) {
    return (
      <div
        data-testid="oportunidad-compu"
        className={`tarjeta-compu oportunidad-compu relative flex h-full flex-col ${href && !preview ? "oportunidad-compu-enlace" : ""}`}
      >
        {href && !preview && (
          <Link
            href={href}
            data-testid="opportunity-card-link"
            aria-label={`Ver el turno de ${SKILL_LABELS[shift.position]}${shift.company_name ? ` en ${shift.company_name}` : ""}`}
            className="absolute inset-0 z-[1] rounded-[20px] foco-propio focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-(--focus-ring)"
          />
        )}
        <div className="oportunidad-compu-cabeza">
          <Link
            href={`/companies/${shift.company_id}`}
            onClick={(e) => e.stopPropagation()}
            className="pastilla-compu pastilla-compu-hondo oportunidad-compu-local relative z-10 min-w-0"
          >
            <span className="truncate">{shift.company_name ?? "Local"}</span>
            {shift.company_verified && (
              <span title="Comercio verificado" className="flex shrink-0">
                <ShieldIcon size={13} aria-hidden />
                <span className="sr-only">Comercio verificado</span>
              </span>
            )}
          </Link>
          {shift.urgent && (
            <span className="pastilla-compu pastilla-compu-urg ml-auto">
              <FlameIcon size={13} aria-hidden /> Urgente
            </span>
          )}
          <span className={`relative z-10 ${shift.urgent ? "" : "ml-auto"}`}>
            <SaveShiftButton shiftId={shift.id} className="oportunidad-compu-guardar" />
          </span>
        </div>
        <Title className="oportunidad-compu-puesto line-clamp-2">{SKILL_LABELS[shift.position]}</Title>
        <p className="oportunidad-compu-dato flex items-center gap-1.5">
          <MapPinIcon size={15} className="shrink-0" aria-hidden />
          <span className="min-w-0 truncate">
            {shift.city ?? "Ubicación a confirmar"}
            {distanceKm != null && ` · a ${formatDistance(distanceKm)}`}
          </span>
        </p>
        <p className="oportunidad-compu-pago">
          {pay.amount}
          {pay.suffix && <span className="oportunidad-compu-sufijo">{pay.suffix}</span>}
        </p>
        {pay.note ? (
          <p className="oportunidad-compu-dato">{pay.note}</p>
        ) : (
          perHour && <p className="oportunidad-compu-dato">≈ {formatMoney(perHour, shift.currency)} por hora</p>
        )}
        <p className="oportunidad-compu-dato mt-2 flex items-center gap-1.5">
          <ClockIcon size={15} className="shrink-0" aria-hidden />
          <span>
            {formatShiftWhenLive(shift)}
            {minutes != null && pay.kind !== "por_hora" && <> · {formatDuration(minutes)}</>}
          </span>
        </p>
        {(shift.tips || shift.meal || shift.dress_code) && (
          <div className="oportunidad-compu-pastillas">
            {shift.tips && <span className="pastilla-compu">Propinas</span>}
            {shift.meal && <span className="pastilla-compu">Comida del personal</span>}
            {shift.dress_code && <span className="pastilla-compu">Vestimenta: {shift.dress_code}</span>}
          </div>
        )}
        {(onApply || onPass) && (
          <div className="oportunidad-compu-acciones relative z-10">
            {onPass && (
              <button
                type="button"
                aria-label="No, gracias"
                title="No, gracias"
                onClick={onPass}
                disabled={applying || locked || applied}
                className="oportunidad-compu-tecla text-danger-text"
              >
                <CloseIcon size={16} />
              </button>
            )}
            {hasDirections && (
              <button
                type="button"
                aria-label="Cómo llegar"
                title="Cómo llegar"
                onClick={comoLlegar}
                className="oportunidad-compu-tecla"
              >
                <NavigationIcon size={16} />
              </button>
            )}
            {shareable && (
              <button
                type="button"
                aria-label="Compartir"
                title="Compartir"
                onClick={compartir}
                className="oportunidad-compu-tecla"
              >
                <ShareIcon size={16} />
              </button>
            )}
            {onApply &&
              (applied ? (
                <p className="oportunidad-compu-hecho">
                  <CheckIcon size={16} /> {ofrecido ? "Te ofreciste" : "Postulado"}
                </p>
              ) : (
                <button
                  type="button"
                  onClick={onApply}
                  disabled={applying || locked}
                  aria-busy={applying}
                  className={`boton-compu boton-compu-chico oportunidad-compu-postular ${acento ? "boton-compu-ambar" : "boton-hondo"}`}
                >
                  {applying ? (
                    <>
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                      <span className="sr-only">Cargando…</span>
                    </>
                  ) : (
                    textoPostularse(shift)
                  )}
                </button>
              ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`relative flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-card shadow-[var(--shadow-float)] ring-1 ring-line ${
        href && !preview ? "transition hover:ring-primary/40" : ""
      }`}
    >
      {href && !preview && (
        <Link
          href={href}
          data-testid="opportunity-card-link"
          aria-label={`Ver el turno de ${SKILL_LABELS[shift.position]}${shift.company_name ? ` en ${shift.company_name}` : ""}`}
          className="absolute inset-0 z-[1] rounded-[var(--radius-card)] foco-propio focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-(--focus-ring)"
        />
      )}
      {/* Hero: antes competía 50/50 por el alto con el cuerpo (ambos flex-1) —
          en pantallas más bajas o con dress code largo, el cuerpo perdía esa
          pulseada y su cola (el botón de compartir) quedaba recortada en
          silencio por el `overflow-hidden` del padre, sin scroll ni aviso
          (bug real reportado por Julieta con captura, 2026-07-29). El hero
          tiene una altura fija (`shrink-0`, no negocia) y el cuerpo se lleva
          TODO el resto — con su propio scroll de respaldo (ver abajo) para
          cualquier combinación de contenido/pantalla que igual no entre.
          42%→36%→31% (Julieta, 2026-08-16 y 2026-08-17, pidiendo dos veces
          que "Cómo llegar" entre sin deslizar): con el body real medido
          (pago, fecha/cantidad/dress code, "Cómo llegar") el hero al 42%
          dejaba el cuerpo al límite en viewports comunes — cualquier dress
          code de una línea más ya lo hacía scrollear.

          FIX ESTRUCTURAL (Julieta, 2026-08-17: "el título Mozo y Palermo
          está muy junto de Mi comercio, bajalo para que no se superponga").
          Era una regresión que introduje yo al bajar el hero a 31%: sus dos
          bloques (pastilla del comercio arriba, título+ubicación abajo)
          estaban `absolute` contra un alto FIJO, así que al achicar el alto
          por debajo de lo que mide el contenido, los bloques se pisan — el
          alto no reacciona al contenido. Ahora el hero es un flex column con
          los dos bloques EN FLUJO (`justify-between`): el `min-h` cubre lo
          que miden de verdad (~54px la fila de arriba + ~82px el título y la
          ubicación + aire), así que superponerse es imposible por
          construcción, no por haber elegido bien un número. Sólo el fondo
          (foto/gradiente/velo) sigue absolute, que es lo que corresponde. */}
      {/* 31% → 42% (DS v5.0): el cuerpo se achicó (sin el chip del rubro ni
          la fila "1 persona") y a 31% quedaba un hueco blanco de ~300px entre
          el horario y "Cómo llegar". El `min-h` y el flex en flujo de abajo
          siguen evitando que los bloques del banner se pisen. */}
      <div
        data-hero
        className={`relative flex shrink-0 flex-col justify-between overflow-hidden ${
          compacta ? "h-28" : "h-[42%] min-h-[148px]"
        }`}
      >
        {hasPhoto ? (
          <img
            src={cldThumb(heroPhoto, 800)}
            alt={shift.company_name ?? "Local"}
            onError={() => setBroken(true)}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          // Banner sin foto: el cielo (ADR-0028, 2026-11-19; Julieta no quería
          // el bloque de color plano por rubro). El ícono del rubro va en un
          // círculo de vidrio y la nube cambia según el turno.
          <PortadaCielo
            id={shift.id}
            Icon={Icon}
            iconoEn={compacta ? "ninguno" : "centro-izq"}
            nubeEn={compacta ? "abajo" : "medio"}
          />
        )}
        {/* Velo para legibilidad del texto sobre la foto */}
        {hasPhoto && (
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-black/25" />
        )}

        {/* Top: comercio + urgente. `truncate` en el nombre del comercio (antes
            sin tope: un nombre largo envolvía a 2 líneas y se superponía con
            el título de abajo — bug real reportado por Julieta con captura,
            "Catering Puerto Madero" pisando "Personal de eventos", 2026-07-29). */}
        <div className="relative flex items-center justify-between gap-2 p-3.5">
          <div className="flex min-w-0 flex-col items-start gap-1.5">
            {preview ? (
              <span className="inline-flex min-w-0 items-center gap-2 rounded-full bg-card py-1 pl-1 pr-3 shadow-sm">
                <Avatar src={shift.company_logo_url} name={shift.company_name ?? "Local"} size="sm" />
                <span className="truncate text-sm font-bold text-ink">{shift.company_name ?? "Local"}</span>
              </span>
            ) : (
              <Link
                href={`/companies/${shift.company_id}`}
                onClick={(e) => e.stopPropagation()}
                className="relative z-10 inline-flex min-w-0 items-center gap-2 rounded-full bg-card py-1 pl-1 pr-3 shadow-sm"
              >
                <Avatar src={shift.company_logo_url} name={shift.company_name ?? "Local"} size="sm" />
                <span className="truncate text-sm font-bold text-ink">{shift.company_name ?? "Local"}</span>
                {/* En la tarjeta baja el sello (ADR-0011) es el escudo junto al nombre. */}
                {compacta && shift.company_verified && (
                  <span title="Comercio verificado" className="flex shrink-0">
                    <ShieldIcon size={14} className="text-cielo-text" aria-hidden />
                    <span className="sr-only">Comercio verificado</span>
                  </span>
                )}
              </Link>
            )}
            {/* ADR-0011: el mismo sello que `ShiftCard`; el dato ya viaja. */}
            {shift.company_verified && !compacta && (
              <Badge tone="trust" icon={<ShieldIcon size={11} />} className="shadow-sm">
                Comercio verificado
              </Badge>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {shift.urgent && (
              <span className="inline-flex items-center gap-1 rounded-full bg-card px-2.5 py-1 text-xs font-bold text-danger-text shadow-sm">
                <FlameIcon size={13} /> Urgente
              </span>
            )}
            <span className="relative z-10">
              <SaveShiftButton shiftId={shift.id} />
            </span>
          </div>
        </div>

        {/* Bottom: puesto + ubicación. `line-clamp-2` tope al título (algunos
              rubros, "Personal de eventos"/"Ayudante de cocina", ya ocupan 2
              líneas en columnas angostas) para que nunca crezca más de lo que
              el hero tiene reservado. */}
        {!compacta && (
          <div className="relative px-5 pb-4">
            {/* Blanco sobre la foto con velo y sobre los tonos profundos; sobre
                el color de marca, `on-brand` (ver `heroInk`). */}
            <Title className={`line-clamp-2 font-display text-h1 font-medium ${ink.strong}`}>
              {SKILL_LABELS[shift.position]}
            </Title>
            <p className={`mt-1 inline-flex items-center gap-1.5 text-sm font-medium ${ink.soft}`}>
              <MapPinIcon size={15} />
              {shift.city ?? "Ubicación a confirmar"}
              {/* Al 85% y no al 70%: sobre el degradé violeta que probó la landing
                  el 70% daba 3,98:1 (medido con píxeles a 390 y 1440px); al
                  85%, 5,1. */}
              {distanceKm != null && <span className={ink.softer}>· a {formatDistance(distanceKm)}</span>}
            </p>
          </div>
          )}
      </div>

      {/* Cuerpo: ya no compite con el hero por el alto (el hero ahora es fijo,
          arriba). `overflow-y-auto` sólo por debajo de `md` — en mobile el
          mazo mide su alto contra el viewport real y con dress code largo
          algunos dispositivos igual se quedan cortos (bug real confirmado con
          captura, Julieta 2026-07-29): esto scrollea en vez de recortar en
          silencio. "Compartir por WhatsApp" (que ocupaba espacio acá abajo)
          se sacó el 2026-08-16 — duplicaba `ShareShiftButton`, que ya vive en
          /turno/[id], y tapaba "Cómo llegar" en pantallas más bajas (pedido
          de Julieta: "no sé si aporta algo, sacando eso entra bien cómo
          llegar sin quedar oculto"). En `md+` se saca (`md:overflow-visible`) — ahí
          la tarjeta ya tiene un alto fijo generoso (grilla de escritorio) y un
          overflow-y-auto anidado atrapaba la rueda del mouse (confirmado
          antes: rompía el scroll de toda la grilla).
          `touch-pan-y`: sin esto, arrancar el arrastre DENTRO de este
          scroll (en vez de sobre la foto del hero) hacía que el navegador se
          quedara con el gesto para sí (scroll vertical) y nunca lo dejara
          llegar al `drag="x"` de SwipeDeck — el swipe para aceptar/rechazar
          sólo funcionaba arrancando justo sobre la parte ilustrada (bug real,
          Julieta 2026-07-31). Con `touch-pan-y` el navegador sólo reclama el
          gesto si es vertical y deja pasar el horizontal. */}
      {/* Vuelve a `pb-5` parejo: el `pb-10` era el hueco que necesitaba la
          pista de scroll para no taparle "Cómo llegar", y esa pista ya no
          existe (ver abajo). */}
      {/* `justify-start` + `mt-auto` en la acción, NO `justify-between` en todo
          el cuerpo (auditoría de espaciado, 2026-09-10). Con `justify-between`
          el sobrante se abría ENTRE el pago y las fechas: medido a 390×844,
          ~250px de blanco muerto en el medio de la tarjeta, con el pago
          arriba de todo y la fecha pegada al botón. El aire tiene que estar
          antes de la acción —ahí se lee como respiro— y no partiendo al medio
          el contenido, que es lo que lo hace ver como un error de layout. */}
      <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto px-5 pb-5 pt-3 touch-pan-y md:overflow-visible">
        {compacta && (
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-chip)] bg-cielo-tint text-cielo-text">
              <Icon size={22} />
            </span>
            <div className="min-w-0">
              <Title className="line-clamp-2 font-display text-h1 font-medium leading-tight text-ink">
                {SKILL_LABELS[shift.position]}
              </Title>
              <p className="mt-0.5 flex items-center gap-1.5 text-sm font-medium text-ink-soft">
                <MapPinIcon size={15} className="shrink-0" />
                <span className="min-w-0 truncate">
                  {shift.city ?? "Ubicación a confirmar"}
                  {distanceKm != null && ` · a ${formatDistance(distanceKm)}`}
                </span>
              </p>
            </div>
          </div>
        )}
        {/* Pago y horario (DS v5.0): el monto en el mismo formato que el
            home y el detalle ("$38.000"), con el pago por hora al lado —
            los turnos duran distinto, y el total solo engaña (ADR-0012) —; y
            el horario en 24 h ("Hoy · 20:00 – 02:00"), no "08:00 p. m.".
            Sin el chip del ícono del rubro que iba a la derecha: repetía el
            ícono del banner y en oscuro quedaba como un cuadro pálido. Sin la
            fila "1 persona": un turno es siempre una persona (ADR-0003).
            El monto en TINTA, no en ámbar (2026-09-24): el ámbar es de la
            acción ("Postularme"), y con el pago también en ámbar cada tarjeta
            tenía dos ámbares compitiendo. Mismo criterio que `ShiftCard` desde
            la fase N; el tamaño (`text-price`) es lo que lo hace dominar. */}
        <div>
          <p className={`text-label font-bold uppercase tracking-wide text-ink-mute ${compacta ? "sr-only" : ""}`}>Pago</p>
          <p className="text-price font-extrabold tracking-tight text-ink">
            {pay.amount}
            {pay.suffix && (
              <span className="ml-1.5 text-body font-bold tracking-normal text-ink/70">{pay.suffix}</span>
            )}
          </p>
          {/* Turno reofrecido (U080): el número ya es por hora; la línea dice
              por qué. En los demás, el pago por hora de siempre. */}
          {pay.note ? (
            <p className="text-xs font-medium text-ink-soft">{pay.note}</p>
          ) : (
            perHour && (
              <p className="text-xs font-medium text-ink-mute">
                ≈ {formatMoney(perHour, shift.currency)} por hora
              </p>
            )
          )}
        </div>

        <div className="space-y-1.5 text-body text-ink/80">
          <p className="flex items-center gap-2">
            <ClockIcon size={18} className="shrink-0 text-ink-mute" />
            <span>
              {formatShiftWhenLive(shift)}
              {minutes != null && pay.kind !== "por_hora" && (
                <span className="text-ink-mute"> · {formatDuration(minutes)}</span>
              )}
            </span>
          </p>
        </div>

        {/* Qué incluye: los mismos chips que el detalle del turno. */}
        {(shift.tips || shift.meal || shift.dress_code) && (
          <div className="flex flex-wrap gap-1.5">

            {shift.tips && <span className="rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-ink/70">Propinas</span>}
            {shift.meal && <span className="rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-ink/70">Comida del personal</span>}
            {shift.dress_code && (
              <span className="max-w-full break-words rounded-2xl bg-surface px-2.5 py-1 text-xs font-semibold text-ink/70">
                Vestimenta: {shift.dress_code}
              </span>
            )}
          </div>
        )}

        <div className="relative z-10 mt-auto space-y-3 pt-2">
          {/* "Cómo llegar" ACÁ, antes de decidir: quien ve la oferta necesita
              saber si le conviene ir ANTES de postularse, no recién cuando ya
              lo asignaron (antes sólo estaba en /my-shifts, con el turno ya
              aceptado — al revés de lo que hace falta; Julieta, 2026-07-29).
              stopPropagation para no interferir con el swipe/drag del mazo. */}
          {/* Compartir (2026-10-04, pedido de Julieta: en Buscar la tarjeta
              tenía un hueco grande entre los datos y "Cómo llegar"). Va AL
              LADO de "Cómo llegar", no en una fila propia: son las dos
              acciones secundarias (sirven antes de decidir y no comprometen
              nada), así que se leen como un par, y no suman alto — el motivo
              por el que el "Compartir por WhatsApp" de 2026-08-16 se había
              sacado de esta tarjeta era justamente que empujaba "Cómo llegar"
              fuera de vista. */}
          {(hasDirections || shareable) && !compacta && (
            <div className="flex gap-2">
              {hasDirections && (
                <button
                  type="button"
                  aria-label="Cómo llegar"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    window.open(
                      `https://www.google.com/maps/dir/?api=1&destination=${shift.latitude},${shift.longitude}`,
                      "_blank",
                      "noopener,noreferrer"
                    );
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-full border border-line bg-card py-2.5 text-sm font-semibold text-ink/80 active:scale-[0.98]"
                >
                  <NavigationIcon size={16} /> Cómo llegar
                </button>
              )}
              {shareable && (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    shareShift(shift, `${window.location.origin}/turno/${shift.id}`);
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-full border border-line bg-card py-2.5 text-sm font-semibold text-ink/80 active:scale-[0.98]"
                >
                  <ShareIcon size={16} /> Compartir
                </button>
              )}
            </div>
          )}

          {/* Decidir sin swipe (grilla de escritorio): mismo par de acciones
              que el mazo mobile, como botones directos. */}
          {(onApply || onPass) && (
            <div className="flex gap-2">
              {onPass && (
                <button
                  type="button"
                  aria-label="No, gracias"
                  onClick={onPass}
                  disabled={applying || locked || applied}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line bg-card text-danger-text disabled:opacity-50"
                >
                  <CloseIcon size={18} />
                </button>
              )}
              {/* La tarjeta baja de la compu no lleva la fila de «Cómo llegar» y
                  «Compartir»: van como dos teclas de ícono en esta fila. */}
              {compacta && hasDirections && (
                <button
                  type="button"
                  aria-label="Cómo llegar"
                  title="Cómo llegar"
                  onClick={comoLlegar}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line bg-card text-ink/80"
                >
                  <NavigationIcon size={18} />
                </button>
              )}
              {compacta && shareable && (
                <button
                  type="button"
                  aria-label="Compartir"
                  title="Compartir"
                  onClick={compartir}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line bg-card text-ink/80"
                >
                  <ShareIcon size={18} />
                </button>
              )}
              {onApply &&
                (applied ? (
                  <p className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-success-tint text-sm font-semibold text-success-text">
                    <CheckIcon size={16} /> {ofrecido ? "Te ofreciste" : "Postulado"}
                  </p>
                ) : (
                  <Button
                    fullWidth
                    size="sm"
                    variant={acento ? "primary" : "surface"}
                    className={acento ? "" : "boton-hondo"}
                    loading={applying}
                    textoCargando="Enviando…"
                    disabled={applying || locked}
                    onClick={onApply}
                  >
                    {textoPostularse(shift)}
                  </Button>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* Acá vivía la pista de scroll (degradé blanco + chevron), agregada el
          2026-07-31 cuando el cuerpo era más largo y no era obvio que hubiera
          más abajo. Se saca (Julieta, 2026-08-17: "saca el botón de deslizar,
          todo tiene que entrar bien"): con el WhatsApp ya fuera de la tarjeta
          y el hero más chico, el contenido entra completo, así que la pista
          anunciaba un scroll que ya no existe — y encima el degradé se
          dibujaba ENCIMA de "Cómo llegar" y lo hacía ver apagado, que fue el
          síntoma reportado. El `overflow-y-auto` del cuerpo se mantiene como
          red de seguridad para combinaciones raras (dress code muy largo en
          una pantalla muy baja): si alguna vez hace falta scrollear, se puede
          igual, sólo que ya no se anuncia. */}
    </div>
  );
}
