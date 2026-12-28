"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { isNotFound } from "@/lib/errors";
import { bienvenidaHref } from "@/lib/safe-next";
import ImageUpload from "@/components/ImageUpload";
import { saveProfilePart } from "@/lib/worker-profile";
import { useAuth } from "@/lib/auth-context";
import { SKILL_LABELS, WorkerEarnings, WorkerProfile } from "@/lib/types";
import {
  BADGE_ICONS,
  BADGE_LABELS,
  levelLabel,
  punctualityDetail,
} from "@/lib/reputation";
import { useEsCompu } from "@/lib/use-es-compu";
import { ErrorBanner, NubesCielo, SinFoto, Skeleton } from "@/components/ui";
import EditableName from "@/components/EditableName";
import PerfilFaltanteCard from "@/components/PerfilFaltanteCard";
import Logo from "@/components/Logo";
import AvailableNowToggle from "@/components/worker/AvailableNowToggle";
import IdentityVerificationCard from "@/components/worker/IdentityVerificationCard";
import ReceivedReviews from "@/components/ReceivedReviews";
import { DatoSuave as Dato, FilaSuave, FilasSuaves, ReputacionGrande } from "@/components/profile/ProfileParts";
import TarjetaPersona, { IndicadoresPersona, indicadoresDe } from "@/components/profile/TarjetaPersonaCompu";
import { shareBusinessInvite } from "@/lib/business-invite";
import { AwardIcon, CheckIcon } from "@/components/icons";
import { formatArs, plural } from "@/lib/format";

const LISTA = new Intl.ListFormat("es", { style: "long", type: "conjunction" });

/**
 * El Perfil de quien trabaja, con la dirección suave (ADR-0028, maqueta
 * `T-Perfil`): «¿cómo me ven?». El cielo medio con el nombre, los puestos y la
 * zona; la foto a caballo de la hoja; y en la hoja la reputación como número
 * grande, una reseña y el resto de los datos y accesos como filas suaves.
 *
 * Reemplaza a la tarjeta `WorkerGameCard` y a las filas con ícono de color:
 * los datos y las acciones son los mismos (foto, nombre, nivel, nota, turnos,
 * puntualidad, ganancias, cancelaciones, ausencias, años, insignias, puestos,
 * verificación de identidad, «Disponible ahora», editar, invitar, ajustes y
 * las reseñas). El perfil del comercio y el del admin siguen en
 * `app/profile/page.tsx`, sin cambios.
 *
 * En la compu (desde `lg`, ADR-0033; maqueta
 * `docs/design-system/propuestas/compu-tarjetas/perfil-trabajador.html`) es la
 * misma forma que la ficha pública, para que quien trabaja se vea como lo ve el
 * comercio: el lienzo y la grilla de 8 + 4. A la izquierda la tarjeta
 * protagonista (`TarjetaPersona`: la foto con su cámara, el nombre con su lápiz,
 * el nivel, la identidad y los cuatro indicadores), las reseñas y las
 * insignias; a la derecha «Disponible ahora», las ganancias, los accesos y la
 * nota de identidad. El celular y la tablet siguen con el cielo y la hoja.
 */
export default function PerfilTrabajador() {
  const { token, user } = useAuth();
  const compu = useEsCompu();
  const [profile, setProfile] = useState<WorkerProfile | null>(null);
  const [earnings, setEarnings] = useState<WorkerEarnings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // La cuenta existe pero todavía no completó su perfil (el servidor contesta 404).
  const [sinPerfil, setSinPerfil] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  // Lo avisa la tarjeta de verificación, que ya pide `/identity/me`. Hasta que
  // contesta vale lo que dice el perfil.
  const [estadoIdentidad, setEstadoIdentidad] = useState<string | null>(null);

  const pedirPerfil = useCallback(() => {
    if (!token) return;
    api
      .get<WorkerProfile>("/workers/me/profile", token)
      .then(setProfile)
      .catch((err) => {
        // Un 404 no es un error: la cuenta todavía no completó su perfil, y
        // se le muestra cómo hacerlo en vez de un cartel rojo.
        if (isNotFound(err)) setSinPerfil(true);
        else setError(err instanceof ApiError ? err.message : "No se pudo cargar tu reputación");
      })
      .finally(() => setLoading(false));
  }, [token]);

  // Aparte del perfil: si falla, la pantalla igual se ve completa sin las
  // ganancias, en vez de tapar toda la reputación por esto.
  const pedirGanancias = useCallback(() => {
    if (!token) return;
    api
      .get<WorkerEarnings>("/workers/me/earnings", token)
      .then(setEarnings)
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    pedirPerfil();
    pedirGanancias();
  }, [pedirPerfil, pedirGanancias]);

  function reintentar() {
    setError(null);
    setLoading(true);
    pedirPerfil();
    // Lo que tumbó al perfil suele tumbar también a las ganancias: se piden de nuevo.
    if (earnings === null) pedirGanancias();
  }

  async function savePhoto(url: string) {
    if (!token) return;
    // El endpoint reemplaza el perfil, no lo parchea. `saveProfilePart` lee el
    // perfil del servidor justo antes de escribir (la copia de esta pantalla
    // puede estar vieja si la persona guardó otra cosa en otra pestaña) y
    // manda todo con la foto nueva encima.
    setPhotoError(null);
    try {
      const saved = await saveProfilePart(token, { photo_url: url });
      setProfile(saved);
    } catch {
      // `ImageUpload` no espera este guardado: sin aviso, la foto subida
      // quedaba sin guardar y la persona no se enteraba.
      setPhotoError("No pudimos guardar tu foto. Probá de nuevo.");
    }
  }

  const verificada = estadoIdentidad
    ? estadoIdentidad === "verificada"
    : Boolean(profile?.identidad_verificada);
  // Un solo ámbar por pantalla: mientras el formulario de verificación está a
  // la vista, la acción es «Enviar a revisión» y «Disponible ahora» va quieta.
  const verificacionALaVista = !verificada && estadoIdentidad !== "pendiente";

  // Las métricas aparecen con el primer turno completado (sobrecarga visual,
  // 2026-09-30): a quien recién arranca no se le muestra una pantalla de
  // ceros diciéndole lo que no tiene.
  const hasHistory = (profile?.events_completed ?? 0) > 0;
  // Las cancelaciones y las ausencias no esperan al primer turno hecho: son
  // parte de la reputación desde que existen, y esconderlas le hace creer a la
  // persona que no cuentan (U082/U089). Sólo se ven acá, en el perfil propio:
  // lo que ve un comercio sale de otra pantalla y no cambia.
  const hasStrikes = Boolean(profile && (profile.cancellations > 0 || profile.no_shows > 0));
  const conGanancias = hasHistory && earnings !== null && Number(earnings.total_earned) > 0;

  // Un puesto que esta versión de la app no conoce no se nombra.
  const puestos = (profile?.skills ?? []).map((skill) => SKILL_LABELS[skill]).filter(Boolean);
  const bajada = [puestos.length > 0 ? LISTA.format(puestos) : null, profile?.city || null]
    .filter(Boolean)
    .join(" · ");

  // Un solo tomate por pantalla: con el formulario de verificación a la vista,
  // la acción sigue siendo «Enviar a revisión» y este botón va quieto. Sin ese
  // formulario (identidad en revisión o ya verificada), este cartel es la
  // acción y «Disponible ahora» va quieta.
  const cartelSinPerfil = sinPerfil && (
    <PerfilFaltanteCard
      title="Te falta completar tu perfil"
      body="Completá tu zona y tus oficios para poder postularte."
      actionLabel="Completar mi perfil"
      href={bienvenidaHref("/profile")}
      secundario={verificacionALaVista}
    />
  );

  if (compu) {
    const nombre = user?.full_name ?? "Perfil";
    const indicadores = profile ? indicadoresDe(profile) : [];
    return (
      <div
        data-testid="perfil-trabajador-compu"
        className="estilo-suave pantalla-compu lienzo-compu min-h-[calc(100dvh-var(--chrome-top))]"
      >
        <div className="grilla-compu items-start">
          <div className="col-span-8 flex min-w-0 flex-col gap-5">
            <TarjetaPersona
              testId="perfil-protagonista"
              accionesArriba
              avatar={
                // La foto se sube tocándola, y se guarda sola (como en el celular).
                <div className="perfil-foto shrink-0">
                  {profile ? (
                    <ImageUpload avatar size={96} value={profile.photo_url} onChange={savePhoto} fallbackLabel={nombre} />
                  ) : (
                    <div className="foto-subir h-24 w-24 overflow-hidden rounded-full">
                      <SinFoto nombre={user?.full_name ?? "V"} id={user?.id} />
                    </div>
                  )}
                </div>
              }
              titulo={
                <>
                  {/* El título de la pantalla es el nombre; el botón que lo edita se llama «Editar nombre», así que el encabezado va aparte. */}
                  <h1 className="sr-only">{nombre}</h1>
                  <EditableName className="protagonista-titulo m-0! break-words" />
                </>
              }
              lugar={bajada && <p className="mt-1 break-words text-fila font-medium text-ink">{bajada}</p>}
              pastillas={
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {profile && <span className="pastilla-compu pastilla-compu-hondo">Nivel {levelLabel((profile.level ?? "bronce").toLowerCase())}</span>}
                  {verificada && (
                    <span className="pastilla-compu pastilla-compu-ok">
                      <CheckIcon size={14} strokeWidth={2.6} aria-hidden />
                      Identidad verificada
                    </span>
                  )}
                </div>
              }
              acciones={
                <Link href="/profile/edit" className="boton-compu boton-compu-vidrio">
                  Editar perfil
                </Link>
              }
            >
              {profile ? (
                hasHistory ? (
                  <IndicadoresPersona indicadores={indicadores} />
                ) : (
                  <p className="mt-5 text-fila font-semibold text-ink-soft">Tu reputación arranca con tu primer turno.</p>
                )
              ) : (
                loading && <Skeleton className="mt-6 h-[88px] w-full rounded-[16px]" />
              )}
              {photoError && (
                <p role="alert" className="mt-4 text-sm font-semibold text-danger-text">
                  {photoError}
                </p>
              )}
            </TarjetaPersona>

            {error && (
              <section className="tarjeta-compu [&>[role=alert]]:mt-0">
                <ErrorBanner message={error} onRetry={reintentar} />
              </section>
            )}
            {cartelSinPerfil}

            {/* La verificación va arriba mientras no está aprobada: es lo que destraba todo. Aprobada, el sello es la pastilla de arriba y queda sólo la nota, a la derecha. */}
            {!verificada && (
              <section className="tarjeta-compu p-2!">
                <div className="max-w-xl">
                  <IdentityVerificationCard requerida={Boolean(profile?.verificacion_requerida)} onStatusChange={setEstadoIdentidad} />
                </div>
              </section>
            )}

            {/* Sin reseñas no se muestra nada: una sección que dice «Todavía no tenés reseñas» es otra cosa que le cuenta a la persona nueva lo que no tiene. */}
            <ReceivedReviews suave enTarjeta verEnCabeza />

            {profile && hasHistory && (
              <section aria-labelledby="insignias-perfil" className="tarjeta-compu">
                <div className="tarjeta-compu-cabeza">
                  <h2 id="insignias-perfil" className="tarjeta-compu-titulo">
                    Insignias
                  </h2>
                </div>
                {profile.badges.length > 0 ? (
                  <ul className="flex flex-wrap gap-2">
                    {profile.badges.map((badge) => {
                      const Icon = BADGE_ICONS[badge] ?? AwardIcon;
                      return (
                        <li key={badge} className="pastilla-compu">
                          <Icon size={14} className="text-primary-text" aria-hidden />
                          {BADGE_LABELS[badge] ?? badge}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-sm text-ink-soft">Todavía no tenés insignias — completá turnos para ganarlas.</p>
                )}
              </section>
            )}
          </div>

          <div className="col-span-4 flex min-w-0 flex-col gap-5">
            <AvailableNowToggle token={token} quieta={verificacionALaVista || sinPerfil} enTarjeta />

            {profile && (hasHistory || hasStrikes) && (
              <section aria-label="Ganancias y cancelaciones" className="tarjeta-compu">
                <dl className={`renglones-compu m-0 -mt-3 ${hasStrikes ? "" : "-mb-3"}`}>
                  {conGanancias && earnings && (
                    <div>
                      <dt>
                        <span className="block font-bold text-ink">Ganado este mes</span>
                        <span className="block text-caption text-ink-soft">{`${formatArs(Number(earnings.total_earned))} en total`}</span>
                      </dt>
                      <dd className="text-h3">{formatArs(Number(earnings.this_month_earned))}</dd>
                    </div>
                  )}
                  <div>
                    <dt>Cancelaciones</dt>
                    <dd>{String(profile.cancellations)}</dd>
                  </div>
                  {(profile.no_shows > 0 || !hasHistory) && (
                    <div>
                      <dt>Ausencias</dt>
                      <dd>{String(profile.no_shows)}</dd>
                    </div>
                  )}
                  {/* Los años van en los indicadores; sin ellos (cero), acá como hoy. */}
                  {hasHistory && profile.years_experience <= 0 && (
                    <div>
                      <dt>Años de experiencia</dt>
                      <dd>{plural(profile.years_experience, "año", "años")}</dd>
                    </div>
                  )}
                </dl>
                {/* Si una no corresponde, el camino es Soporte: un toque, no «buscalo en Ajustes». */}
                {hasStrikes && (
                  <p className="mt-3 text-caption text-ink-soft">
                    ¿Alguna no corresponde? Escribinos a{" "}
                    <Link href="/support" className="font-semibold text-primary-text underline underline-offset-2">
                      Soporte
                    </Link>
                  </p>
                )}
              </section>
            )}

            <div className="tarjeta-compu tarjeta-compu-filas">
              <FilasSuaves enTarjeta>
                <FilaSuave onClick={shareBusinessInvite}>Invitá a tu comercio</FilaSuave>
                <FilaSuave href="/profile/settings">Ajustes</FilaSuave>
              </FilasSuaves>
            </div>

            {verificada && <IdentityVerificationCard sinSello onStatusChange={setEstadoIdentidad} />}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="estilo-suave mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col md:min-h-[calc(100dvh-var(--chrome-top))] pagina-compu">
      {/* El cielo medio: el nombre, los puestos y la zona. La foto no vive
          acá sino en la hoja, que la sube 60 px sobre el cielo. */}
      <div className="app-cielo cielo-limpio cielo-franja px-5 pb-11 pt-5 md:pt-6">
        <NubesCielo nubes={[{ forma: "a", ancho: 250, pos: { right: -56, top: 44 } }]} />
        {/* En el celular no hay encabezado: el «oído» crema va arriba, sobre el
            cielo, como en el Inicio y el Panel (la captura de referencia de
            Julieta, 2026-11-28). En la compu está en la barra de arriba. */}
        <div className="mb-3 md:hidden">
          <Logo size={44} />
        </div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            {/* El título de la pantalla es el nombre. El botón que lo edita
                se llama «Editar nombre», así que el encabezado va aparte:
                adentro del `h1`, un lector de pantalla anunciaba «Editar
                nombre» como título. */}
            <h1 className="sr-only">{user?.full_name ?? "Perfil"}</h1>
            <div className="titulo-pantalla">
              <EditableName />
            </div>
            {bajada && <p className="mt-1 break-words text-fila font-semibold">{bajada}</p>}
          </div>
          {/* Con texto, no con un lápiz: el lápiz chico junto al nombre edita sólo el nombre (TRAB-03). */}
          <Link
            href="/profile/edit"
            className="boton-vidrio h-11 shrink-0 px-4 text-fila font-semibold transition active:scale-95"
          >
            Editar perfil
          </Link>
        </div>
        {/* A la derecha de la foto, que asoma desde la hoja. */}
        <div className="ml-[124px] mt-4 flex min-h-8 items-center md:ml-[148px]">
          {profile && <span className="chip-vidrio">Nivel {levelLabel((profile.level ?? "bronce").toLowerCase())}</span>}
        </div>
      </div>

      <div className="hoja hoja-grilla -mt-7 flex-1 px-5 pb-10 pt-[18px] md:flex-none md:px-6">
        {/* La foto se sube ACÁ, tocándola (Julieta, 2026-09: «la foto se tiene
            que poder subir arriba con el nombre»), y se guarda sola. */}
        <div className="perfil-foto absolute left-5 top-[-60px] z-[2] md:left-6">
          {profile ? (
            <ImageUpload
              avatar
              size={108}
              value={profile.photo_url}
              onChange={savePhoto}
              fallbackLabel={user?.full_name ?? "Vos"}
            />
          ) : (
            <div className="foto-subir h-[108px] w-[108px] overflow-hidden rounded-full">
              <SinFoto nombre={user?.full_name ?? "V"} id={user?.id} />
            </div>
          )}
        </div>

        <div className="flex min-h-8 justify-end pl-[124px]">
          {verificada && (
            <span className="chip-suave text-success-text">
              <CheckIcon size={14} strokeWidth={2.6} aria-hidden />
              Identidad verificada
            </span>
          )}
        </div>
        {photoError && (
          <p role="alert" className="mt-5 text-sm font-semibold text-danger-text">
            {photoError}
          </p>
        )}

        <div className="mt-7 lg:grid lg:grid-cols-12 lg:items-start lg:gap-6 2xl:gap-8">
          <div className="flex flex-col gap-5 lg:col-span-8">
            {loading && (
              <div aria-hidden>
                <Skeleton className="h-16 w-56" />
                <Skeleton className="mt-5 h-24 w-full" />
              </div>
            )}
            {error && <ErrorBanner message={error} onRetry={reintentar} />}
            {cartelSinPerfil}

            {profile && (
              <ReputacionGrande
                rating={profile.rating}
                cantidad={profile.events_completed}
                singular="turno hecho"
                varios="turnos hechos"
                detalle={punctualityDetail(profile)}
                conHistoria={hasHistory}
                vacio={
                  <p className="text-fila font-semibold text-ink-soft">
                    Tu reputación arranca con tu primer turno.
                  </p>
                }
              />
            )}

            {/* Sin reseñas no se muestra nada: una sección que dice «Todavía
                no tenés reseñas» es otra cosa que le cuenta a la persona nueva
                lo que no tiene. */}
            <ReceivedReviews suave />

            {/* La verificación va arriba mientras no está aprobada: es lo que
                destraba todo. Aprobada, el sello es el chip de arriba y acá
                queda sólo la nota, al final de la hoja. */}
            {!verificada && (
              <div className="caja-suave">
                <IdentityVerificationCard requerida={Boolean(profile?.verificacion_requerida)} onStatusChange={setEstadoIdentidad} />
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-col gap-5 lg:col-span-4 lg:mt-0">
            <AvailableNowToggle token={token} quieta={verificacionALaVista || sinPerfil} />

            {profile && (hasHistory || hasStrikes) && (
              <div>
                <FilasSuaves as="dl">
                  {conGanancias && earnings && (
                    <Dato
                      nombre="Ganado este mes"
                      detalle={`${formatArs(Number(earnings.total_earned))} en total`}
                      valor={formatArs(Number(earnings.this_month_earned))}
                    />
                  )}
                  <Dato nombre="Cancelaciones" valor={String(profile.cancellations)} />
                  {(profile.no_shows > 0 || !hasHistory) && (
                    <Dato nombre="Ausencias" valor={String(profile.no_shows)} />
                  )}
                  {hasHistory && (
                    <Dato nombre="Años de experiencia" valor={String(profile.years_experience)} />
                  )}
                </FilasSuaves>
                {/* Si una no corresponde, el camino es Soporte: un toque, no
                    «buscalo en Ajustes». */}
                {hasStrikes && (
                  <p className="mt-3 px-1 text-caption text-ink-soft">
                    ¿Alguna no corresponde? Escribinos a{" "}
                    <Link
                      href="/support"
                      className="font-semibold text-primary-text underline underline-offset-2"
                    >
                      Soporte
                    </Link>
                  </p>
                )}
              </div>
            )}

            {profile && hasHistory && (
              <div>
                <h2 className="px-1 text-caption font-semibold text-ink-soft">Insignias</h2>
                {profile.badges.length > 0 ? (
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
                ) : (
                  <p className="mt-1 px-1 text-sm text-ink-soft">
                    Todavía no tenés insignias — completá turnos para ganarlas.
                  </p>
                )}
              </div>
            )}

            <FilasSuaves>
              {/* Una fila y no una tarjeta: es una acción que se usa de vez en
                  cuando, no algo que el perfil tenga que gritar. */}
              <FilaSuave onClick={shareBusinessInvite}>Invitá a tu comercio</FilaSuave>
              <FilaSuave href="/profile/settings">Ajustes</FilaSuave>
            </FilasSuaves>

            {verificada && <IdentityVerificationCard sinSello onStatusChange={setEstadoIdentidad} />}
          </div>
        </div>
      </div>
    </div>
  );
}
