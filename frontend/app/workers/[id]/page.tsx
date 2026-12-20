"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useRequireAuth } from "@/lib/use-require-auth";
import { WorkerProfile } from "@/lib/types";
import { useEsCompu } from "@/lib/use-es-compu";
import { Avatar, ErrorBanner, Skeleton } from "@/components/ui";
import FichaSuave from "@/components/profile/FichaSuave";
import FichaTrabajadorContenido from "@/components/profile/FichaTrabajadorContenido";
import TarjetaPersona, { IndicadoresPersona, indicadoresDe, puestosDe } from "@/components/profile/TarjetaPersonaCompu";
import { FavoriteToggle } from "@/components/profile/FichaTrabajadorContenido";
import { hasRating } from "@/lib/reputation";
import { CheckIcon, ChevronLeftIcon } from "@/components/icons";
import { InvitarATurno } from "@/components/employer/Invitar";

/** El esqueleto de la hoja: la reputación, unas líneas y las filas de datos. */
function EsqueletoHoja() {
  return (
    <div aria-hidden>
      <Skeleton className="h-16 w-56" />
      <Skeleton className="mt-5 h-4 w-full" />
      <Skeleton className="mt-2 h-4 w-2/3" />
      <Skeleton className="mt-5 h-40 w-full rounded-[18px]" />
    </div>
  );
}

export default function PublicWorkerProfilePage() {
  const { token, user } = useRequireAuth();
  const router = useRouter();
  const compu = useEsCompu();
  const params = useParams<{ id: string }>();
  const [profile, setProfile] = useState<WorkerProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Sin historial (entrada directa, notificación, pestaña nueva) `back()` no
  // hace nada: se cae a Buscar, el origen razonable del comercio.
  const goBack = () => {
    if (window.history.length > 1) router.back();
    else router.push("/search");
  };

  const load = useCallback(() => {
    if (!token) return;
    setLoading(true);
    api
      .get<WorkerProfile>(`/workers/${params.id}`, token)
      .then((data) => {
        setProfile(data);
        setError(null);
      })
      .catch((err) => setError(getErrorMessage(err, "No se pudo cargar el perfil")))
      .finally(() => setLoading(false));
  }, [token, params.id]);

  useEffect(() => {
    load();
  }, [load]);

  // En la compu (ADR-0033; maqueta `docs/design-system/propuestas/compu-tarjetas/ficha-trabajador.html`)
  // es la ficha de Candidatos a pantalla completa: la vuelta, y la grilla de
  // 8 + 4 sobre el lienzo. El celular y la tablet siguen con el cielo y la hoja.
  if (compu) {
    return (
      <div data-testid="ficha-trabajador-compu" className="estilo-suave pantalla-compu lienzo-compu min-h-[calc(100dvh-var(--chrome-top))]">
        {/* Cargando o con error no hay vuelta arriba (el error trae su «Volver», como en el celular): se guarda el lugar. */}
        {profile && !loading && !error ? (
          <button type="button" onClick={goBack} aria-label="Volver" className="boton-compu boton-compu-sec boton-compu-cuadrado mb-5">
            <ChevronLeftIcon size={18} />
          </button>
        ) : (
          <div aria-hidden className="mb-5 h-[46px]" />
        )}
        {loading ? (
          <>
            <h1 className="sr-only">Perfil</h1>
            <div className="grilla-compu items-start">
              <section className="tarjeta-compu col-span-12" aria-hidden>
                <div className="flex items-center gap-5">
                  <Skeleton className="h-24 w-24 rounded-full" />
                  <Skeleton className="h-9 w-72" />
                </div>
                <Skeleton className="mt-6 h-[88px] w-full rounded-[16px]" />
              </section>
            </div>
          </>
        ) : error ? (
          <section className="tarjeta-compu [&>[role=alert]]:mt-0">
            <h1 className="sr-only">Perfil</h1>
            <ErrorBanner message={error} onRetry={load} />
            <button type="button" onClick={goBack} className="boton-compu boton-compu-sec mt-4">
              Volver
            </button>
          </section>
        ) : profile ? (
          <FichaCompu profile={profile} workerId={params.id} token={token} esComercio={user?.role === "employer"} />
        ) : null}
      </div>
    );
  }

  if (loading) {
    return (
      <FichaSuave cargando>
        <EsqueletoHoja />
      </FichaSuave>
    );
  }
  if (error) {
    return (
      <FichaSuave>
        <ErrorBanner message={error} onRetry={load} />
        <button type="button" onClick={goBack} className="boton boton-quieto mt-4 min-h-[44px] px-5 text-sm font-semibold">
          Volver
        </button>
      </FichaSuave>
    );
  }
  if (!profile) return null;

  const name = profile.full_name ?? "Trabajador/a";

  return (
    <FichaSuave
      titulo={profile.age != null ? `${name}, ${profile.age}` : name}
      bajada={profile.city ?? undefined}
      fotoUrl={profile.photo_url}
      inicial={name}
      idFoto={params.id}
      onVolver={goBack}
      sello={
        profile.identidad_verificada && (
          <span className="chip-suave text-success-text">
            <CheckIcon size={14} strokeWidth={2.6} aria-hidden />
            Identidad verificada
          </span>
        )
      }
    >
      {/* En lg+ las reseñas pasan a la columna de al lado, sobre la misma
          hoja (mismo criterio que el perfil propio); en el celular van debajo,
          en el mismo orden. Lo que más ayuda al comercio a vetear antes de
          asignar. Lo que se cuenta es de `FichaTrabajadorContenido`. */}
      {/* «Invitar a mi turno» (ADR-0046): la acción de la ficha para el comercio. */}
      {user?.role === "employer" && token && (
        <div className="mb-5">
          <InvitarATurno workerProfileId={params.id} token={token} profile={profile} />
        </div>
      )}
      <FichaTrabajadorContenido
        profile={profile}
        workerId={params.id}
        token={token}
        esComercio={user?.role === "employer"}
        enColumnas
      />
    </FichaSuave>
  );
}

/** La ficha en la compu: la tarjeta protagonista de Candidatos (`TarjetaPersona`) y el resto de la grilla. */
function FichaCompu({
  profile,
  workerId,
  token,
  esComercio,
}: {
  profile: WorkerProfile;
  workerId: string;
  token: string | null | undefined;
  esComercio: boolean;
}) {
  const nombre = profile.full_name ?? "Trabajador/a";
  const sinHistoria = !(profile.events_completed > 0 || hasRating(profile.rating));
  return (
    <FichaTrabajadorContenido
      profile={profile}
      workerId={workerId}
      token={token}
      esComercio={esComercio}
      enGrilla
      nombre={nombre}
      cabeza={
        <TarjetaPersona
          testId="ficha-protagonista"
          avatar={<Avatar src={profile.photo_url} name={nombre} id={workerId} size="xl" cielo />}
          titulo={
            <h1 className="protagonista-titulo titulo-nombre m-0! break-words">{profile.age != null ? `${nombre}, ${profile.age}` : nombre}</h1>
          }
          lugar={profile.city && <p className="mt-1 break-words text-fila font-medium text-ink">{profile.city}</p>}
          pastillas={
            profile.identidad_verificada && (
              <span className="pastilla-compu pastilla-compu-ok mt-2">
                <CheckIcon size={14} strokeWidth={2.6} aria-hidden />
                Identidad verificada
              </span>
            )
          }
          // Sólo el comercio (el propio trabajador no ve ni sabe quién lo favoriteó: bookmark privado y unidireccional).
          acciones={
            esComercio &&
            token && (
              <div className="flex flex-wrap items-start gap-2.5">
                <InvitarATurno workerProfileId={workerId} token={token} profile={profile} compu />
                <FavoriteToggle workerProfileId={workerId} token={token} variante="compu" />
              </div>
            )
          }
        >
          <IndicadoresPersona indicadores={indicadoresDe(profile)} conNuevo={sinHistoria} nuevoDetalle={puestosDe(profile)} />
        </TarjetaPersona>
      }
    />
  );
}
