"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { SKILL_LABELS, WorkerProfile } from "@/lib/types";
import { CV_OPEN_ERROR, openCv } from "@/lib/cv";
import {
  BADGE_ICONS,
  BADGE_LABELS,
  formatPunctuality,
  hasRate,
  hasRating,
  levelLabel,
  NEW_LABEL,
} from "@/lib/reputation";
import { DatoSuave, FilasSuaves, ReputacionGrande } from "@/components/profile/ProfileParts";
import WorkerReviews from "@/components/WorkerReviews";
import { AwardIcon, ClipboardIcon, DownloadIcon, HeartIcon } from "@/components/icons";
import { plural } from "@/lib/format";
import { firstNameOf } from "@/lib/shift-next-step";

/** Botón "Favorito" (comercio → trabajador), sólo visible para empleadores
 * (el propio trabajador no ve ni sabe quién lo favoriteó — bookmark privado
 * y unidireccional, ver docs/STATUS.md). Idempotente en el backend: no hace
 * falta manejar 409 al togglear. */
export function FavoriteToggle({
  workerProfileId,
  token,
  variante = "boton",
}: {
  workerProfileId: string;
  token: string;
  /** «corazon»: el botón cuadrado de la tarjeta protagonista de Candidatos en la compu (ADR-0033).
   *  «compu»: el mismo botón con su texto, en la tarjeta protagonista de la ficha pública. */
  variante?: "boton" | "corazon" | "compu";
}) {
  const [isFavorite, setIsFavorite] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ is_favorite: boolean }>(`/favorites/${workerProfileId}/status`, token)
      .then((data) => {
        if (!cancelled) setIsFavorite(data.is_favorite);
      })
      .catch(() => {
        // Sin favorito visible no rompe la pantalla: el trabajador sigue
        // viéndose igual, sólo no se puede togglear hasta reintentar.
      });
    return () => {
      cancelled = true;
    };
  }, [workerProfileId, token]);

  async function toggle() {
    if (isFavorite === null || busy) return;
    setBusy(true);
    const next = !isFavorite;
    setIsFavorite(next); // optimista
    try {
      if (next) {
        await api.put<{ is_favorite: boolean }>(`/favorites/${workerProfileId}`, undefined, token);
      } else {
        await api.del<{ is_favorite: boolean }>(`/favorites/${workerProfileId}`, undefined, token);
      }
    } catch (err) {
      setIsFavorite(!next); // revertir si falló
      if (!(err instanceof ApiError)) throw err;
    } finally {
      setBusy(false);
    }
  }

  if (isFavorite === null) return null;

  if (variante === "corazon") {
    return (
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={isFavorite}
        aria-label={isFavorite ? "Quitar de favoritos" : "Agregar a favoritos"}
        className="boton-compu boton-compu-vidrio boton-compu-cuadrado disabled:opacity-60"
      >
        <HeartIcon size={20} filled={isFavorite} />
      </button>
    );
  }

  if (variante === "compu") {
    return (
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={isFavorite}
        className="boton-compu boton-compu-vidrio disabled:opacity-60"
      >
        <HeartIcon size={18} filled={isFavorite} />
        {isFavorite ? "Favorito" : "Agregar a favoritos"}
      </button>
    );
  }

  // «Agregar» es la acción de la pantalla (azul hondo, el ámbar no se usa acá);
  // ya favorito, queda quieto con el corazón lleno.
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      aria-pressed={isFavorite}
      className={`boton inline-flex min-h-[48px] w-full items-center justify-center gap-2 px-5 py-2 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-60 ${
        isFavorite ? "boton-quieto" : "boton-hondo"
      }`}
    >
      <HeartIcon size={16} filled={isFavorite} />
      {isFavorite ? "Favorito" : "Agregar a favoritos"}
    </button>
  );
}

/**
 * Lo que se cuenta de una persona en su ficha vista desde afuera: la
 * reputación, el favorito (sólo el comercio), la bio, los puestos, los datos,
 * el CV, las insignias y las reseñas. Lo comparten `/workers/[id]` (la
 * pantalla entera) y la ficha al lado de Candidatos en la compu
 * (`candidate/FichaCandidato`), para que las dos digan siempre lo mismo.
 *
 * `enColumnas`: en lg+ las reseñas pasan a la columna de al lado (la
 * pantalla entera); sin esto, todo va en una columna.
 *
 * `enTarjetas` (ADR-0033, Candidatos en la compu): en vez de una columna, las
 * mismas partes en dos tarjetas, «Sobre <nombre>» y «Reseñas». La reputación
 * y el favorito los pone quien la usa en la tarjeta protagonista
 * (`candidate/FichaCandidato`): acá no se repiten.
 *
 * `enGrilla` (ADR-0033, la ficha pública en la compu): la grilla de 8 + 4 entera.
 * A la izquierda `cabeza` (la tarjeta protagonista, que pone la pantalla) y
 * «Sobre <nombre>»; a la derecha «Reseñas» e «Insignias», cada una en su
 * tarjeta. Sin «Ver ficha completa»: ya se está en ella.
 */
export default function FichaTrabajadorContenido({
  profile,
  workerId,
  token,
  esComercio,
  enColumnas = false,
  enTarjetas = false,
  enGrilla = false,
  cabeza,
  nombre,
}: {
  profile: WorkerProfile;
  workerId: string;
  token: string | null | undefined;
  esComercio: boolean;
  enColumnas?: boolean;
  enTarjetas?: boolean;
  enGrilla?: boolean;
  /** Sólo con `enGrilla`: lo que va arriba de «Sobre <nombre>», en la columna de la izquierda. */
  cabeza?: React.ReactNode;
  /** El nombre de la persona, para «Sobre <nombre>» (la lista ya lo tiene). */
  nombre?: string | null;
}) {
  // Cuántas reseñas hay, para la cabeza de su tarjeta (sólo en tarjetas).
  const [cuentaResenas, setCuentaResenas] = useState<number | null>(null);
  const [cvError, setCvError] = useState<string | null>(null);
  // El CV se abre con un link que vence que se pide al tocar (ADR-0021): el
  // perfil no trae una URL que sirva sola. `cv_kind` sólo llega a quien hoy
  // lo puede ver (la persona, un admin o un comercio con un turno o una
  // postulación de ella).
  const abrirCv = async (download: boolean) => {
    setCvError(null);
    if (!(await openCv(profile.id, token ?? null, download))) setCvError(CV_OPEN_ERROR);
  };
  // Un puesto que esta versión de la app no conoce no se nombra.
  const puestos = profile.skills.filter((skill) => SKILL_LABELS[skill]);
  const conHistoria = hasRate(profile.events_completed) || hasRating(profile.rating);

  if (enTarjetas || enGrilla) {
    const pila = firstNameOf(nombre ?? profile.full_name) ?? "esta persona";
    const insignias = profile.badges.map((badge) => {
      const Icon = BADGE_ICONS[badge] ?? AwardIcon;
      return (
        <li key={badge} className="pastilla-compu">
          <Icon size={14} className="text-primary-text" aria-hidden />
          {BADGE_LABELS[badge] ?? badge}
        </li>
      );
    });
    const sobre = (
      <section aria-labelledby="sobre-ficha" className="tarjeta-compu">
        <div className="tarjeta-compu-cabeza">
          <h2 id="sobre-ficha" className="tarjeta-compu-titulo">
            Sobre {pila}
          </h2>
          {!enGrilla && (
            <Link href={`/workers/${workerId}`} className="enlace-compu">
              Ver ficha completa
            </Link>
          )}
        </div>
        {profile.bio && <p className="max-w-[68ch] break-words text-fila text-ink">{profile.bio}</p>}
        {puestos.length > 0 && (
          <ul className={`flex flex-wrap gap-2 ${profile.bio ? "mt-4" : ""}`}>
            {puestos.map((skill) => (
              <li key={skill} className="pastilla-compu pastilla-compu-hondo">
                {SKILL_LABELS[skill]}
              </li>
            ))}
          </ul>
        )}
        <dl className={`renglones-compu ${profile.bio || puestos.length > 0 ? "mt-3" : ""}`}>
          {/* La experiencia va en los indicadores de la tarjeta protagonista; sin años, acá, como hoy. */}
          {profile.years_experience <= 0 && (
            <div>
              <dt>Experiencia</dt>
              <dd>{plural(profile.years_experience, "año", "años")}</dd>
            </div>
          )}
          <div>
            <dt>Nivel</dt>
            <dd>{levelLabel(profile.level)}</dd>
          </div>
          <div>
            <dt>Disponibilidad</dt>
            <dd>{profile.is_available ? "Disponible" : "No disponible"}</dd>
          </div>
          {profile.languages.length > 0 && (
            <div>
              <dt>Idiomas</dt>
              <dd>{profile.languages.join(", ")}</dd>
            </div>
          )}
          {profile.certifications.length > 0 && (
            <div>
              <dt>Certificaciones</dt>
              <dd>{profile.certifications.join(", ")}</dd>
            </div>
          )}
        </dl>
        {profile.cv_kind && (
          <div className="mt-4 border-t border-line pt-4">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void abrirCv(false)} className="boton-compu boton-compu-chico boton-compu-sec">
                <ClipboardIcon size={16} /> Ver CV
              </button>
              {profile.cv_kind === "file" && (
                <button type="button" onClick={() => void abrirCv(true)} className="boton-compu boton-compu-chico boton-compu-sec">
                  <DownloadIcon size={16} /> Descargar
                </button>
              )}
            </div>
            {cvError && (
              <p role="alert" className="mt-2 text-sm text-danger-text">
                {cvError}
              </p>
            )}
          </div>
        )}
        {/* Con `enGrilla` las insignias tienen su propia tarjeta. */}
        {!enGrilla && profile.badges.length > 0 && (
          <div className="mt-4 border-t border-line pt-4">
            <h3 className="text-caption font-semibold text-ink-soft">Insignias</h3>
            <ul className="mt-2 flex flex-wrap gap-2">{insignias}</ul>
          </div>
        )}
      </section>
    );
    const resenas = (
      <section aria-labelledby="resenas" className="tarjeta-compu">
        <div className="tarjeta-compu-cabeza">
          <h2 id="resenas" className="tarjeta-compu-titulo">
            Reseñas
          </h2>
          {cuentaResenas !== null && cuentaResenas > 0 && (
            <span className="pastilla-compu" aria-label={plural(cuentaResenas, "reseña", "reseñas")}>
              {cuentaResenas}
            </span>
          )}
        </div>
        <WorkerReviews workerProfileId={workerId} suave onCount={setCuentaResenas} />
      </section>
    );

    if (enGrilla) {
      return (
        <div className="grilla-compu items-start">
          <div className="col-span-8 flex min-w-0 flex-col gap-5">
            {cabeza}
            {sobre}
          </div>
          <div className="col-span-4 flex min-w-0 flex-col gap-5">
            {resenas}
            {profile.badges.length > 0 && (
              <section aria-labelledby="insignias" className="tarjeta-compu">
                <div className="tarjeta-compu-cabeza">
                  <h2 id="insignias" className="tarjeta-compu-titulo">
                    Insignias
                  </h2>
                </div>
                <ul className="flex flex-wrap gap-2">{insignias}</ul>
              </section>
            )}
          </div>
        </div>
      );
    }
    return (
      <>
        {sobre}
        {resenas}
      </>
    );
  }

  return (
    <div className={enColumnas ? "lg:grid lg:grid-cols-12 lg:items-start lg:gap-6 2xl:gap-8" : undefined}>
      <div className={`flex flex-col gap-5 ${enColumnas ? "lg:col-span-8" : ""}`}>
        <ReputacionGrande
          rating={profile.rating}
          cantidad={profile.events_completed}
          singular="turno hecho"
          varios="turnos hechos"
          detalle={hasRate(profile.events_completed) ? `puntualidad ${formatPunctuality(profile.punctuality_rate)}` : null}
          conHistoria={conHistoria}
          mostrarCantidad={profile.events_completed > 0}
          vacio={<p className="text-fila font-semibold text-ink-soft">{NEW_LABEL}</p>}
        />

        {/* Sólo el comercio (el propio trabajador no ve ni sabe quién lo
            favoriteó: bookmark privado y unidireccional). */}
        {esComercio && token && <FavoriteToggle workerProfileId={workerId} token={token} />}

        {profile.bio && <p className="max-w-[68ch] break-words text-base text-ink">{profile.bio}</p>}

        {puestos.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {puestos.map((skill) => (
              <li key={skill} className="chip-suave">
                {SKILL_LABELS[skill]}
              </li>
            ))}
          </ul>
        )}

        <FilasSuaves as="dl">
          <DatoSuave nombre="Experiencia" valor={plural(profile.years_experience, "año", "años")} />
          <DatoSuave nombre="Nivel" valor={levelLabel(profile.level)} />
          <DatoSuave nombre="Disponibilidad" valor={profile.is_available ? "Disponible" : "No disponible"} />
          {profile.languages.length > 0 && <DatoSuave largo nombre="Idiomas" valor={profile.languages.join(", ")} />}
          {profile.certifications.length > 0 && (
            <DatoSuave largo nombre="Certificaciones" valor={profile.certifications.join(", ")} />
          )}
        </FilasSuaves>

        {profile.cv_kind && (
          <div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void abrirCv(false)}
                className="boton boton-quieto inline-flex min-h-[44px] items-center justify-center gap-2 px-4 py-2 text-sm font-semibold transition active:scale-95"
              >
                <ClipboardIcon size={16} /> Ver CV
              </button>
              {/* Un link pegado a mano (Drive, LinkedIn) no se descarga desde acá. */}
              {profile.cv_kind === "file" && (
                <button
                  type="button"
                  onClick={() => void abrirCv(true)}
                  className="boton boton-quieto inline-flex min-h-[44px] items-center justify-center gap-2 px-4 py-2 text-sm font-semibold transition active:scale-95"
                >
                  <DownloadIcon size={16} /> Descargar
                </button>
              )}
            </div>
            {cvError && (
              <p role="alert" className="mt-2 text-sm text-danger-text">
                {cvError}
              </p>
            )}
          </div>
        )}

        {profile.badges.length > 0 && (
          <div>
            <h2 className="px-1 text-caption font-semibold text-ink-soft">Insignias</h2>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {profile.badges.map((badge) => {
                const Icon = BADGE_ICONS[badge] ?? AwardIcon;
                return (
                  <li key={badge} className="chip-suave">
                    <Icon size={14} className="text-primary-text" aria-hidden />
                    {BADGE_LABELS[badge] ?? badge}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      <section aria-labelledby="resenas" className={`mt-7 ${enColumnas ? "lg:col-span-4 lg:mt-0" : ""}`}>
        <h2 id="resenas" className="px-1 text-caption font-semibold text-ink-soft">
          Reseñas
        </h2>
        <div className="mt-2">
          <WorkerReviews workerProfileId={workerId} suave />
        </div>
      </section>
    </div>
  );
}
