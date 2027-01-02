"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { CompanyProfile } from "@/lib/types";
import { resumenDeLocales, type Local } from "@/lib/locales";
import { formatPunctuality, hasPaymentRate, hasRating } from "@/lib/reputation";
import { useEsCompu } from "@/lib/use-es-compu";
import { ErrorBanner, NubesCielo, SinFoto, Skeleton } from "@/components/ui";
import BusinessVerificationCard from "@/components/company/BusinessVerificationCard";
import LateCancellations from "@/components/company/LateCancellations";
import EditableName from "@/components/EditableName";
import Logo from "@/components/Logo";
import ReceivedReviews from "@/components/ReceivedReviews";
import { FilaSuave, FilasSuaves, ReputacionGrande } from "@/components/profile/ProfileParts";
import { iniciales } from "@/components/candidate/CandidatoDestacado";
import { CheckIcon, PencilIcon } from "@/components/icons";

/** Los accesos del perfil: los mismos enlaces en el celular (filas suaves) y en
 *  la compu (las filas dentro de una tarjeta, ADR-0033). */
function Accesos({ enTarjeta = false, locales }: { enTarjeta?: boolean; locales: string | null }) {
  return (
    <FilasSuaves enTarjeta={enTarjeta}>
      <FilaSuave href="/profile/edit">Datos del comercio</FilaSuave>
      <FilaSuave href="/profile/locales">
        Tus locales
        {locales && <span className="block text-caption font-normal text-ink-soft">{locales}</span>}
      </FilaSuave>
      <FilaSuave href="/subscription">Mi plan</FilaSuave>
      <FilaSuave href="/favorites">Trabajadores favoritos</FilaSuave>
      <FilaSuave href="/profile/settings">Ajustes</FilaSuave>
    </FilasSuaves>
  );
}

/**
 * El Perfil del comercio, con la dirección suave (ADR-0028; sin maqueta: con
 * las piezas del Perfil de quien trabaja, `worker/PerfilTrabajador`). Responde
 * «¿cómo me ven?»: el cielo con el nombre del local, su rubro y su barrio; el
 * logo a caballo de la hoja; y en la hoja la reputación como número grande,
 * una reseña, la verificación del comercio y los accesos como filas suaves.
 *
 * Los datos y las acciones son los de antes (verificación, cancelaciones
 * tardías, reseñas, Datos del comercio, Mi plan, Favoritos, Ajustes y el
 * nombre de quien está a cargo, que se edita acá). Lo nuevo a la vista es lo
 * que ya llegaba en `GET /companies/me/profile` y no se mostraba: el nombre
 * del local, el logo, la nota, los turnos publicados y el pago a tiempo, que
 * es lo que ve quien trabaja en la ficha del comercio.
 *
 * Sin perfil de comercio todavía (404), el cielo lleva el nombre de la cuenta
 * y la hoja sólo los accesos: «Datos del comercio» es por donde se completa.
 *
 * En la compu (desde `lg`, ADR-0033; maqueta
 * `docs/design-system/propuestas/compu-tarjetas/micomercio.html`) es otra
 * pantalla con los mismos datos: el lienzo con un encabezado de una fila (el
 * logo, el nombre del local con sus pastillas y el lápiz), y debajo la grilla
 * de 8 + 4: «Reputación» (la tarjeta protagonista, con el número, las
 * estrellas y tres recuadros) y la verificación a la izquierda; los accesos y
 * «A cargo» a la derecha. El celular y la tablet siguen con el cielo y la hoja.
 */
export default function PerfilComercio() {
  const { token, user } = useAuth();
  const compu = useEsCompu();
  const [profile, setProfile] = useState<CompanyProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // La tarjeta de verificación ya pide `/identity/me`: avisa acá si la
  // constancia está aprobada, sin pedirlo dos veces.
  const [verificado, setVerificado] = useState(false);
  // Un logo que no carga (archivo borrado, sin red) vuelve a la inicial.
  const [logoRoto, setLogoRoto] = useState(false);
  // El resumen de «Tus locales». Si no carga, la fila queda sin resumen.
  const [locales, setLocales] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    api
      .get<Local[]>("/companies/me/locations", token)
      .then((lista) => setLocales(Array.isArray(lista) && lista.length > 0 ? resumenDeLocales(lista) : null))
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    if (!token) return;
    api
      .get<CompanyProfile>("/companies/me/profile", token)
      .then(setProfile)
      .catch((err) => {
        // Sin perfil todavía no es un error: la pantalla se ve con los accesos.
        if (!(err instanceof ApiError && err.status === 404)) {
          setError(err instanceof ApiError ? err.message : "No se pudo cargar tu comercio");
        }
      })
      .finally(() => setLoading(false));
  }, [token]);

  const nombre = profile?.name || user?.full_name || "Perfil";
  const bajada = [profile?.category || null, profile?.city || null].filter(Boolean).join(" · ");
  const conHistoria = (profile?.events_published ?? 0) > 0;
  const conPagos = profile ? hasPaymentRate(profile.payments_recorded, profile.events_published) : false;
  const tardias = profile?.late_cancellations ?? 0;

  if (compu) {
    // Los recuadros de «Reputación», sólo con lo que hay: nunca un 0 que se lea
    // como «siempre paga tarde» ni un recuadro vacío.
    const recuadros = (conHistoria ? 1 : 0) + (conPagos ? 1 : 0) + (tardias > 0 ? 1 : 0);
    return (
      <div
        data-testid="perfil-comercio-compu"
        className="estilo-suave pantalla-compu lienzo-compu min-h-[calc(100dvh-var(--chrome-top))]"
      >
        <div className="encabezado-compu items-center!">
          <div className="flex min-w-0 items-center gap-[18px]">
            {/* El logo se cambia en «Datos del comercio» (el lápiz de la derecha). */}
            <div className="perfil-foto shrink-0">
              {profile?.logo_url && !logoRoto ? (
                // eslint-disable-next-line @next/next/no-img-element -- logo chico (64 px) de Cloudinary, no amerita next/image
                <img
                  src={profile.logo_url}
                  alt=""
                  width={64}
                  height={64}
                  onError={() => setLogoRoto(true)}
                  className="foto-subir h-16 w-16 rounded-full object-cover"
                />
              ) : (
                <div className="foto-subir h-16 w-16 overflow-hidden rounded-full">
                  <SinFoto nombre={loading ? "" : nombre} id={profile?.id} />
                </div>
              )}
            </div>
            <div className="min-w-0">
              {loading ? (
                <>
                  <h1 className="sr-only">Perfil</h1>
                  <div aria-hidden className="h-[42px] w-60 animate-pulse rounded-full bg-[var(--color-line)] motion-reduce:animate-none" />
                </>
              ) : (
                <h1 className="encabezado-compu-titulo titulo-nombre line-clamp-2 break-words">{nombre}</h1>
              )}
              {bajada && <p className="encabezado-compu-bajada break-words">{bajada}</p>}
            </div>
            <div className="ml-1.5 flex flex-wrap items-center gap-2">
              <span className="pastilla-compu pastilla-compu-hondo">Comercio</span>
              {/* Sólo con la constancia aprobada (claim `negocio_verificado`, G5). */}
              {verificado && (
                <span className="pastilla-compu pastilla-compu-ok">
                  <CheckIcon size={14} strokeWidth={2.6} aria-hidden />
                  Comercio verificado
                </span>
              )}
            </div>
          </div>
          <Link href="/profile/edit" aria-label="Editar perfil" className="boton-compu boton-compu-sec boton-compu-cuadrado">
            <PencilIcon size={18} />
          </Link>
        </div>

        <div className="grilla-compu items-start">
          <div className="col-span-8 flex min-w-0 flex-col gap-5">
            {loading && (
              <section className="tarjeta-compu" aria-hidden>
                <Skeleton className="h-6 w-32" />
                <Skeleton className="mt-4 h-16 w-56" />
                <Skeleton className="mt-5 h-24 w-full" />
              </section>
            )}
            {error && <ErrorBanner message={error} />}

            {/* La reputación, como la ve quien trabaja en la ficha del local. */}
            {profile && (
              <section className="tarjeta-compu tarjeta-protagonista" data-testid="tarjeta-reputacion">
                <div className="tarjeta-compu-cabeza mb-1.5!">
                  <h2 className="tarjeta-compu-titulo">Reputación</h2>
                </div>
                {conHistoria && hasRating(profile.rating) ? (
                  <ReputacionGrande
                    rating={profile.rating}
                    cantidad={profile.events_published}
                    singular="turno publicado"
                    varios="turnos publicados"
                    conHistoria
                    mostrarCantidad={false}
                  />
                ) : (
                  !conHistoria && <p className="text-fila font-semibold text-ink-soft">Tu reputación arranca con tu primer turno.</p>
                )}
                {recuadros > 0 && (
                  <ul
                    data-testid="reputacion-recuadros"
                    className={`indicadores-ficha-compu ${conHistoria && hasRating(profile.rating) ? "" : "mt-1!"}`}
                    style={{ gridTemplateColumns: `repeat(${recuadros}, minmax(0, 1fr))` }}
                  >
                    {conHistoria && (
                      <li className="indicador-ficha-compu">
                        <p className="indicador-ficha-compu-numero">{profile.events_published}</p>
                        <p className="indicador-ficha-compu-etiqueta font-semibold text-ink!">
                          {profile.events_published === 1 ? "Turno publicado" : "Turnos publicados"}
                        </p>
                      </li>
                    )}
                    {conPagos && (
                      <li className="indicador-ficha-compu">
                        <p className="indicador-ficha-compu-numero">{formatPunctuality(profile.on_time_payment_rate)}</p>
                        <p className="indicador-ficha-compu-etiqueta font-semibold text-ink!">Pago a tiempo</p>
                      </li>
                    )}
                    <LateCancellations enRecuadro count={tardias} />
                  </ul>
                )}
              </section>
            )}

            <BusinessVerificationCard enTarjeta onVerifiedChange={setVerificado} />

            {/* Sin reseñas no se muestra nada (sobrecarga visual, 2026-09-30). */}
            <ReceivedReviews suave enTarjeta />
          </div>

          <div className="col-span-4 flex min-w-0 flex-col gap-5">
            <div className="tarjeta-compu tarjeta-compu-filas">
              <Accesos enTarjeta locales={locales} />
            </div>

            {/* Quién está a cargo: el nombre de la cuenta (se edita acá) y su mail. */}
            <section className="tarjeta-compu">
              <div className="tarjeta-compu-cabeza">
                <h2 className="tarjeta-compu-titulo">A cargo</h2>
              </div>
              <div className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-0.5">
                <span
                  aria-hidden
                  className="col-start-1 row-span-2 row-start-1 flex h-11 w-11 items-center justify-center rounded-full bg-primary-tint text-fila font-extrabold text-primary-text"
                >
                  {iniciales(user?.full_name ?? "")}
                </span>
                <EditableName lapizAparte className="text-fila font-bold text-ink" />
                <p className="ph-no-capture col-start-2 row-start-2 truncate text-sm text-ink-soft">{user?.email}</p>
              </div>
            </section>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="estilo-suave mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col md:min-h-[calc(100dvh-var(--chrome-top))] pagina-compu">
      {/* El cielo medio: el nombre del local, el rubro y el barrio. El logo no
          vive acá sino en la hoja, que lo sube 60 px sobre el cielo. */}
      <div className="app-cielo cielo-limpio cielo-franja px-5 pb-11 pt-5 md:pt-6">
        <NubesCielo nubes={[{ forma: "a", ancho: 250, pos: { right: -56, top: 44 } }]} />
        {/* En el celular no hay encabezado: el «oído» crema va arriba, sobre el
            cielo, como en el Panel (la captura de referencia de Julieta,
            2026-11-28). En la compu está en la barra de arriba. */}
        <div className="mb-3 md:hidden">
          <Logo size={44} />
        </div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            {/* Mientras no se sabe el nombre del local no se pone el de la
                cuenta para cambiarlo un instante después: una barra, y el
                `h1` sólo para lectores. */}
            {loading ? (
              <>
                <h1 className="sr-only">Perfil</h1>
                <div
                  aria-hidden
                  className="h-[35px] w-[62%] animate-pulse rounded-full bg-[rgba(255,255,255,0.35)] motion-reduce:animate-none"
                />
              </>
            ) : (
              <h1 className="titulo-pantalla titulo-nombre line-clamp-2 break-words">{nombre}</h1>
            )}
            {bajada && <p className="mt-1 break-words text-fila font-semibold">{bajada}</p>}
          </div>
          <Link
            href="/profile/edit"
            aria-label="Editar perfil"
            className="boton-vidrio h-11 w-11 shrink-0 transition active:scale-95"
          >
            <PencilIcon size={20} />
          </Link>
        </div>
        {/* A la derecha del logo, que asoma desde la hoja. */}
        <div className="ml-[124px] mt-4 flex min-h-8 items-center md:ml-[148px]">
          <span className="chip-vidrio">Comercio</span>
        </div>
      </div>

      <div className="hoja hoja-grilla -mt-7 flex-1 px-5 pb-10 pt-[18px] md:flex-none md:px-6">
        {/* El logo se cambia en «Datos del comercio» (el lápiz de arriba). */}
        <div className="perfil-foto absolute left-5 top-[-60px] z-[2] md:left-6">
          {profile?.logo_url && !logoRoto ? (
            // eslint-disable-next-line @next/next/no-img-element -- logo chico (108 px) de Cloudinary, no amerita next/image
            <img
              src={profile.logo_url}
              alt=""
              width={108}
              height={108}
              onError={() => setLogoRoto(true)}
              className="foto-subir h-[108px] w-[108px] rounded-full object-cover"
            />
          ) : (
            <div className="foto-subir h-[108px] w-[108px] overflow-hidden rounded-full">
              <SinFoto nombre={loading ? "" : nombre} id={profile?.id} />
            </div>
          )}
        </div>

        <div className="flex min-h-8 justify-end pl-[124px]">
          {/* Sólo con la constancia aprobada (claim `negocio_verificado`, G5):
              el mail confirmado no alcanza para decir «verificado». */}
          {verificado && (
            <span className="chip-suave text-success-text">
              <CheckIcon size={14} strokeWidth={2.6} aria-hidden />
              Comercio verificado
            </span>
          )}
        </div>

        <div className="mt-7 lg:grid lg:grid-cols-12 lg:items-start lg:gap-6 2xl:gap-8">
          <div className="flex flex-col gap-5 lg:col-span-8">
            {loading && (
              <div aria-hidden>
                <Skeleton className="h-16 w-56" />
                <Skeleton className="mt-5 h-24 w-full" />
              </div>
            )}
            {error && <ErrorBanner message={error} />}

            {/* La reputación, como la ve quien trabaja en la ficha del local. */}
            {profile && (
              <ReputacionGrande
                rating={profile.rating}
                cantidad={profile.events_published}
                singular="turno publicado"
                varios="turnos publicados"
                detalle={conPagos ? `pago a tiempo ${formatPunctuality(profile.on_time_payment_rate)}` : null}
                conHistoria={conHistoria}
                vacio={
                  <p className="text-fila font-semibold text-ink-soft">
                    Tu reputación arranca con tu primer turno.
                  </p>
                }
              />
            )}

            {/* Sin reseñas no se muestra nada (sobrecarga visual, 2026-09-30). */}
            <ReceivedReviews suave />

            {/* La verificación va arriba mientras no está aprobada: es lo que
                destraba todo. Aprobada, el sello es el chip de arriba y la
                nota baja al final de la columna. Es una sola tarjeta que
                cambia de orden, no dos: montarla en dos lugares la hacía
                saltar y pedir dos veces el estado (revisión del 2026-11-21). */}
            <div id="verificacion" className={`caja-suave perfil-verificacion ${verificado ? "order-last" : ""}`}>
              <BusinessVerificationCard onVerifiedChange={setVerificado} />
            </div>

            {/* Sólo con al menos una: en cero no dibuja nada. */}
            {profile && <LateCancellations suave count={tardias} />}
          </div>

          <div className="mt-5 flex flex-col gap-5 lg:col-span-4 lg:mt-0">
            <Accesos locales={locales} />

            {/* Quién está a cargo: el nombre de la cuenta (se edita acá) y su
                mail. Como «A cargo de …» lo ve sólo quien trabaja y está asignado
                o confirmado en un turno vigente del comercio: la ficha pública
                muestra sólo el nombre del comercio (2026-12-19). En la compu, en
                una tarjeta suave (`.perfil-a-cargo`). */}
            <div className="perfil-a-cargo px-1">
              <p className="text-caption font-semibold text-ink-soft">A cargo</p>
              <EditableName className="text-fila font-semibold text-ink" />
              <p className="ph-no-capture truncate text-sm text-ink-soft">{user?.email}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
