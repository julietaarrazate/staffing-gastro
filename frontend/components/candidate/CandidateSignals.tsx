import type { ComponentType } from "react";
import { Rating } from "@/components/ui";
import {
  AwardIcon,
  CheckCircleIcon,
  ClockIcon,
  MapPinIcon,
  StarIcon,
  type IconProps,
} from "@/components/icons";
import {
  BADGE_ICONS,
  badgeLabel,
  formatPunctuality,
  formatRating,
  hasPunctuality,
  hasRating,
  levelLabel,
  NEW_LABEL,
  NEW_VERIFIED_LABEL,
  PUNCTUALITY_NO_DATA,
} from "@/lib/reputation";
import { formatDistance, plural } from "@/lib/format";
import { zonaDe } from "@/lib/personas-cerca";

/**
 * Señales legibles de un candidato/postulante, para que el comercio vea *por
 * qué* conviene alguien en vez de un score opaco ("¿Por qué lo elige?"). Todos los datos ya vienen
 * del backend sin consulta extra (matching y JOIN de postulantes).
 */
export interface CandidateSignals {
  rating: number;
  events_completed: number;
  punctuality_rate: number;
  /** Turnos que cuentan para la puntualidad (ADR-0047): el % va con 3 o más. */
  punctuality_samples?: number;
  years_experience: number;
  /** Sólo de quien está «Disponible ahora» (ADR-0059). */
  distance_km?: number | null;
  /** La zona que eligió al registrarse: lo que se dice de quien no está en vivo. */
  zone?: string | null;
  // F1 (auditoría de producto 2026-08-10): insignias/nivel (ADR-0004) ya
  // calculados, ahora visibles donde el comercio decide a quién elegir.
  badges?: string[];
  level?: string;
  /** Sello «Nuevo en Oído · identidad verificada» (ADR-0031, sólo postulantes). */
  nuevo_verificado?: boolean;
}

interface Reason {
  Icon: ComponentType<IconProps>;
  label: string;
}

/**
 * Motivos positivos y VERDADEROS por los que recomendar a alguien, en orden de
 * peso (cercanía → puntualidad → experiencia → calificación → oficio). Sólo se
 * emiten cuando el dato los respalda, para no inflar a quien recién empieza.
 * Se muestran hasta 3 en la tarjeta del recomendado.
 */
export function topReasons(s: CandidateSignals, max = 3): Reason[] {
  const reasons: Reason[] = [];
  if (s.distance_km != null && s.distance_km <= 3) {
    reasons.push({ Icon: MapPinIcon, label: `A ${formatDistance(s.distance_km)} del local` });
  }
  if (hasPunctuality(s) && s.punctuality_rate >= 0.9) {
    reasons.push({ Icon: ClockIcon, label: `Muy puntual (${formatPunctuality(s.punctuality_rate)})` });
  }
  if (s.events_completed >= 10) {
    reasons.push({ Icon: CheckCircleIcon, label: `${plural(s.events_completed, "turno", "turnos")} en Oído` });
  }
  if (s.rating >= 4.5 && s.events_completed >= 1) {
    reasons.push({ Icon: StarIcon, label: "Muy bien calificado" });
  }
  if (s.years_experience >= 3) {
    reasons.push({ Icon: AwardIcon, label: `${s.years_experience} años de oficio` });
  }
  return reasons.slice(0, max);
}

export type ClaveDato = "nota" | "nuevo" | "turnos" | "distancia" | "zona" | "puntual" | "oficio";

export interface DatoCandidato {
  clave: ClaveDato;
  /** Corto, para un chip o un renglón: «4,9», «41 turnos», «A 1,2 km». */
  texto: string;
  /** Partido en número y rótulo, para mostrarlo grande: «41» / «turnos hechos». */
  numero: string;
  rotulo: string;
}

/**
 * Los datos de una persona en pocas palabras y en orden de peso, para la
 * tarjeta de la recomendada y las filas de Candidatos (dirección suave,
 * ADR-0028). Mismas reglas que `CandidateStatChips`: sólo lo que tiene dato
 * (sin turnos hechos no hay nota ni puntualidad; se dice «Nuevo en Oído»).
 */
export function datosCandidato(s: CandidateSignals): DatoCandidato[] {
  const datos: DatoCandidato[] = [];
  const conHistorial = s.events_completed > 0;
  if (hasRating(s.rating)) {
    const nota = formatRating(s.rating);
    datos.push({ clave: "nota", texto: nota, numero: nota, rotulo: "de calificación" });
  } else if (!conHistorial) {
    const nuevo = s.nuevo_verificado ? NEW_VERIFIED_LABEL : NEW_LABEL;
    datos.push({ clave: "nuevo", texto: nuevo, numero: "", rotulo: nuevo });
  }
  if (conHistorial) {
    datos.push({
      clave: "turnos",
      texto: plural(s.events_completed, "turno", "turnos"),
      numero: String(s.events_completed),
      rotulo: s.events_completed === 1 ? "turno hecho" : "turnos hechos",
    });
  }
  if (s.distance_km != null) {
    const distancia = formatDistance(s.distance_km);
    datos.push({ clave: "distancia", texto: `A ${distancia}`, numero: distancia, rotulo: "de tu local" });
  } else if (zonaDe(s)) {
    // De quien no está «Disponible ahora» no se sabe dónde está: va su zona.
    datos.push({ clave: "zona", texto: zonaDe(s) as string, numero: (s.zone as string).trim(), rotulo: "su zona" });
  }
  if (hasPunctuality(s)) {
    const puntual = formatPunctuality(s.punctuality_rate);
    datos.push({ clave: "puntual", texto: `${puntual} puntual`, numero: puntual, rotulo: "puntual" });
  } else if (conHistorial) {
    // Con turnos hechos pero menos de 3 que cuenten: se dice, no se muestra un %.
    datos.push({ clave: "puntual", texto: PUNCTUALITY_NO_DATA, numero: "Sin datos", rotulo: "de puntualidad todavía" });
  }
  if (s.years_experience > 0) {
    const anios = s.years_experience === 1 ? "año" : "años";
    datos.push({
      clave: "oficio",
      texto: `${s.years_experience} ${anios} exp.`,
      numero: String(s.years_experience),
      rotulo: `${anios} de oficio`,
    });
  }
  return datos;
}

/** Chips factuales de confianza (neutros, un solo acento por pantalla). Sólo
 * los que tienen dato: no ensucia con "0 turnos" a quien recién arranca.
 *
 * `onDark` es para cuando estos chips viven adentro de una tarjeta negra (hoy,
 * el candidato recomendado). No es un tema aparte: es la "regla de la tarjeta
 * negra" de COLOR_SYSTEM §3.2 — sobre negro el relleno arena y la tinta al 60%
 * desaparecen, así que el chip pasa a un velo claro con texto crema. Va como
 * prop y no como `dark:` porque no depende del modo del usuario sino de la
 * SUPERFICIE sobre la que está dibujado. Los colores salen de los tokens
 * `on-brand` (globals.css), así la misma tarjeta sirve sobre la marca oscura
 * de siempre y sobre el celeste claro de la landing. */
export function CandidateStatChips({
  signals,
  className,
  onDark = false,
}: {
  signals: CandidateSignals;
  className?: string;
  onDark?: boolean;
}) {
  const hasHistory = signals.events_completed > 0;
  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${className ?? ""}`}>
      {/* `text-white/85` explícito sobre negro: el default de `Rating` es
          `text-ink/70`, que sobre la tarjeta negra desaparece — la estrella se
          veía y el número no. Encontrado mirando el render, no leyendo el
          código: el componente no dice en ningún lado que asuma fondo claro. */}
      {/* Sin turnos hechos en Oído no hay calificación: "★ 0.0" se leía como
          una MALA nota, cuando es alguien que todavía no tuvo su primer
          turno. Se dice lo que es. */}
      {hasRating(signals.rating) ? (
        <Rating value={signals.rating} className={onDark ? "text-on-brand/85" : undefined} />
      ) : (
        !hasHistory && <StatChip onDark={onDark}>{NEW_LABEL}</StatChip>
      )}
      {signals.distance_km != null ? (
        <StatChip onDark={onDark}>{formatDistance(signals.distance_km)}</StatChip>
      ) : (
        zonaDe(signals) && <StatChip onDark={onDark}>{zonaDe(signals)}</StatChip>
      )}
      {hasHistory && <StatChip onDark={onDark}>{plural(signals.events_completed, "turno", "turnos")}</StatChip>}
      {hasPunctuality(signals) ? (
        <StatChip onDark={onDark}>{formatPunctuality(signals.punctuality_rate)} puntual</StatChip>
      ) : (
        hasHistory && <StatChip onDark={onDark}>{PUNCTUALITY_NO_DATA}</StatChip>
      )}
      {signals.years_experience > 0 && (
        <StatChip onDark={onDark}>
          {signals.years_experience} {signals.years_experience === 1 ? "año" : "años"} exp.
        </StatChip>
      )}
      {signals.level && signals.level !== "bronce" && (
        <StatChip onDark={onDark}>{levelLabel(signals.level)}</StatChip>
      )}
      {(signals.badges ?? []).map((badge) => {
        const Icon = BADGE_ICONS[badge] ?? AwardIcon;
        return (
          <span
            key={badge}
            title={badgeLabel(badge)}
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${
              onDark ? "bg-primary text-night" : "bg-primary-tint text-primary-text"
            }`}
          >
            <Icon size={11} /> {badgeLabel(badge)}
          </span>
        );
      })}
    </div>
  );
}

function StatChip({ children, onDark = false }: { children: React.ReactNode; onDark?: boolean }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${
        onDark ? "bg-on-brand/10 text-on-brand/90" : "bg-surface text-ink-soft"
      }`}
    >
      {children}
    </span>
  );
}

/** "Por qué te lo recomendamos": los motivos con el acento de marca.
 *  `onDark`: mismo criterio que `CandidateStatChips` (COLOR_SYSTEM §3.2). */
export function RecommendationReasons({
  signals,
  onDark = false,
}: {
  signals: CandidateSignals;
  onDark?: boolean;
}) {
  const reasons = topReasons(signals);
  if (reasons.length === 0) return null;
  return (
    <div className="mt-3 space-y-1.5">
      {reasons.map(({ Icon, label }) => (
        <p
          key={label}
          className={`flex items-center gap-1.5 text-sm font-medium ${
            onDark ? "text-on-brand/90" : "text-ink/75"
          }`}
        >
          <Icon size={15} className={`shrink-0 ${onDark ? "text-on-brand-icon" : "text-primary-text"}`} />
          {label}
        </p>
      ))}
    </div>
  );
}
