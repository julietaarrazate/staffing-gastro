"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { getErrorMessage, isNotFound } from "@/lib/errors";
import { useRequireAuth } from "@/lib/use-require-auth";
import { isCancellable } from "@/lib/cancelar-turno";
import { useIdempotencyKeys } from "@/lib/idempotency";
import { useTapGuard } from "@/lib/use-tap-guard";
import { limiteParaConfirmar } from "@/lib/plazos-turno";
import { firstNameOf } from "@/lib/shift-next-step";
import { compartirTurno } from "@/lib/shift-share";
import { lineaDeAlcance, SIN_GENTE_CERCA, sinGenteCerca } from "@/lib/alcance";
import { Applicant, CandidateMatch, SKILL_LABELS, STATUS_LABELS, Shift } from "@/lib/types";
import { formatShiftStartPhrase, formatShiftWhen } from "@/lib/datetime";
import {
  activeApplicantCount,
  isUnassigned,
  motivosDe,
  porQueNoHayAQuienElegir,
  rotuloDelPrimero,
  unassignedLabel,
} from "@/lib/applicants";
import CandidatoDestacado from "@/components/candidate/CandidatoDestacado";
import CandidatoFila from "@/components/candidate/CandidatoFila";
import ConfirmarEleccion, { type PersonaPorElegir } from "@/components/candidate/ConfirmarEleccion";
import FichaCandidato from "@/components/candidate/FichaCandidato";
import GuaranteeCard from "@/components/candidate/GuaranteeCard";
import OidoElegido from "@/components/candidate/OidoElegido";
import DejarDeEsperar from "@/components/employer/DejarDeEsperar";
import { BotonInvitar } from "@/components/employer/Invitar";
import type { InvitacionDelTurno } from "@/lib/invitaciones";
import {
  Button,
  CardSkeletons,
  EmptyState,
  ErrorBanner,
  NubesCielo,
  SegmentedControl,
  useToast,
} from "@/components/ui";
import { useLiveRefresh } from "@/lib/live-refresh";
import { useEsCompu } from "@/lib/use-es-compu";
import { useNow } from "@/lib/use-now";
import { usePegajosa } from "@/lib/use-pegajosa";
import { ChevronLeftIcon, UsersIcon } from "@/components/icons";

type Tab = "postulantes" | "recomendados";

// Mismos estados desde los que el servidor deja asignar (`Shift.assign`).
// Mientras el turno no cargó se asume asignable (el servidor igual decide).
const ASSIGNABLE_STATUSES = ["publicado", "buscando_personal"];

/**
 * Carga una lista. 404 (turno ajeno o inexistente) = lista vacía y
 * `notFound` (la pantalla dice «No encontramos este turno», sin distinguir); cualquier otra falla deja `error` y conserva lo ya cargado. Una
 * respuesta vieja que llega tarde no pisa a la más nueva.
 */
function useLoadedList<T>(path: string, token: string | null | undefined) {
  const [items, setItems] = useState<T[]>([]);
  // ¿El servidor contestó bien al menos una vez? Sin eso, una lista vacía no
  // dice que no haya nadie: no se sabe.
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);
  // `silent` (recarga por un aviso, ver `lib/live-refresh.ts`): sin esqueleto
  // y sin marcar error si falla; se conserva lo que ya se ve.
  const reload = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!token) return;
    const mine = ++latest.current;
    if (!silent) setLoading(true);
    try {
      const data = await api.get<T[]>(path, token);
      if (mine !== latest.current) return;
      setItems(data);
      setLoaded(true);
      setError(false);
      setNotFound(false);
    } catch (err) {
      if (mine !== latest.current) return;
      if (isNotFound(err)) {
        setItems([]);
        setError(false);
        setNotFound(true);
      } else if (!silent) {
        setError(true);
      }
    } finally {
      if (mine === latest.current) setLoading(false);
    }
  }, [path, token]);
  return { items, loaded, error, notFound, loading, reload };
}

function ShiftCandidatesContent() {
  const { token } = useRequireAuth({ roles: ["employer"] });
  const router = useRouter();
  const toast = useToast();
  const params = useParams<{ id: string }>();
  const shiftId = params.id;
  const searchParams = useSearchParams();
  // El tab va en la URL (no sólo en state) para que al entrar a un perfil
  // desde "Recomendados" y volver atrás, el back nativo del navegador
  // restaure el mismo tab en vez de reiniciar en "Postulantes" (bug
  // reportado por Julieta: "vuelvo atrás y sale de los recomendados").
  const [tab, setTabState] = useState<Tab>(
    searchParams.get("tab") === "recomendados" ? "recomendados" : "postulantes"
  );
  function setTab(next: Tab) {
    setTabState(next);
    router.replace(`/shifts/${shiftId}/candidates?tab=${next}`, { scroll: false });
  }
  const [shiftCargado, setShift] = useState<Shift | null>(null);
  const [shiftError, setShiftError] = useState(false);
  const [shiftNotFound, setShiftNotFound] = useState(false);
  // Cada lista carga y falla por su cuenta. Un error NUNCA se convierte en
  // lista vacía: «Todavía nadie se postuló» sólo aparece si el servidor
  // contestó bien con cero postulantes. Si ya había datos y una recarga
  // falla, se conservan y se avisa.
  const {
    items: applicants,
    loaded: appsLoaded,
    error: appsError,
    notFound: appsNotFound,
    loading: loadingApps,
    reload: reloadApps,
  } = useLoadedList<Applicant>(`/applications/shifts/${shiftId}`, token);
  const {
    items: candidates,
    loaded: candsLoaded,
    error: candsError,
    loading: loadingCands,
    reload: reloadCands,
  } = useLoadedList<CandidateMatch>(`/shifts/${shiftId}/candidates`, token);
  // Turno ajeno o inexistente: el 404 de CUALQUIERA de los dos pedidos (el del
  // turno o el de postulantes), en la carga inicial o en una recarga. Entonces
  // todo dice «no encontramos»: no queda el encabezado de un turno que ya no
  // se puede ver junto al aviso.
  const turnoNoEncontrado = appsNotFound || shiftNotFound;
  const shift = turnoNoEncontrado ? null : shiftCargado;
  // Mientras se espera a quien se eligió, el reloj corre: «hasta las 15:30» no
  // puede seguir en pantalla a las 15:40.
  const now = useNow(30_000, shift?.status === "asignado");
  // Sin el estado del turno no se ofrece «Asignar»: se carga o se reintenta.
  const canAssign = shift !== null && ASSIGNABLE_STATUSES.includes(shift.status);
  // Quien ya tiene un turno a esa hora se marca al elegir y también mientras se
  // espera a quien se eligió: ahí se decide si conviene no esperar más, y la
  // lista no puede mostrar «Disponible» a quien no puede ir. A quien se eligió no
  // le va. (Lo de verificar la identidad sí es sólo al elegir: promete «vas a
  // poder elegir», y con el turno asignado eso no se sabe.)
  const marcaOcupada = (a: Applicant) =>
    Boolean(a.ocupado_a_esa_hora) &&
    (canAssign || (shift?.status === "asignado" && a.worker_profile_id !== shift.worker_profile_id));
  // «Si algo falla» (antes «Garantía Oído») vale mientras el turno está vivo: buscando, o con
  // alguien asignado o confirmado («si no se presenta, reabrís el turno»).
  // Con el turno cerrado (cancelado, terminado, pagado, sin cubrir) ya no
  // aplica. Mientras no se sabe el estado (cargando o con error) no se
  // muestra, para que no aparezca y desaparezca.
  const mostrarGarantia = shift !== null && isCancellable(shift);
  // La lista llega ordenada del backend (ADR-0031): acá no se reordena.
  // Quien va en la tarjeta grande: el primero, salvo que ya haya tenido este
  // turno y lo haya dejado, o que ya tenga otro a esa hora (esos van al final,
  // en fila y con su marca). El rótulo dice por qué va primero, sólo si hay un
  // motivo con respaldo.
  const primero =
    applicants[0] && !isUnassigned(applicants[0]) && !applicants[0].ocupado_a_esa_hora ? applicants[0] : null;
  const rotuloPrimero = useMemo(() => rotuloDelPrimero(applicants), [applicants]);
  // En la compu (desde `lg`) la lista y la ficha de la persona elegida van lado
  // a lado, y «Elegir a <nombre>» vive en la ficha (el único ámbar): no hay
  // tarjeta destacada, todos van en filas y se elige a quién mirar. En el
  // celular nada cambia.
  const compu = useEsCompu();
  const [verId, setVerId] = useState<string | null>(null);
  const idsDeLaLista =
    tab === "postulantes" ? applicants.map((a) => a.worker_profile_id) : candidates.map((c) => c.profile_id);
  const fichaId = compu ? (verId !== null && idsDeLaLista.includes(verId) ? verId : (idsDeLaLista[0] ?? null)) : null;
  // La persona que se ve queda FIJA: al cargar se elige la primera y sigue
  // siendo esa aunque un aviso en vivo reordene la lista (si no, «Elegir a X»
  // podría cambiar de persona bajo el cursor). Sólo cambia si deja de estar.
  const idsClave = idsDeLaLista.join("|");
  useEffect(() => {
    if (!compu || idsDeLaLista.length === 0) return;
    if (verId === null || !idsDeLaLista.includes(verId)) setVerId(idsDeLaLista[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `idsClave` resume la lista
  }, [compu, idsClave, verId]);
  // «Puedo ir ya» (carril urgente): al elegirla, el turno queda confirmado en el
  // momento. Vale por su postulación, así que también si se la elige desde
  // Recomendados (es lo que mira el servidor).
  const seOfrecioParaYa = (id: string) => applicants.some((a) => a.worker_profile_id === id && a.se_ofrecio_para_ya);
  // Lo mismo para la pregunta de antes de elegir: `null` si no se sabe. Pasa en
  // Recomendados, cuando el turno es para ya y los postulantes no cargaron.
  const sabemosSiPuedeIrYa = appsLoaded || !shift?.apply_commits;
  const fichaDe = (id: string) => {
    const a = tab === "postulantes" ? applicants.find((x) => x.worker_profile_id === id) : undefined;
    if (a)
      return {
        nombre: a.full_name,
        foto: a.photo_url,
        faltaVerificar: canAssign && a.falta_verificar,
        ocupada: marcaOcupada(a),
      };
    const c = candidates.find((x) => x.profile_id === id);
    return c
      ? {
          nombre: c.full_name,
          foto: c.photo_url,
          faltaVerificar: canAssign && c.falta_verificar,
          // El matching no recomienda a quien ya tiene un turno a esa hora.
          ocupada: false,
        }
      : null;
  };
  const destacar = !compu && primero;
  const restoPostulantes = destacar ? applicants.slice(1) : applicants;
  // La pestaña cuenta a quienes están en carrera, como el panel: quien tuvo
  // el turno y lo dejó se lista al final pero no suma (G4).
  const activeApplicants = useMemo(() => activeApplicantCount(applicants), [applicants]);
  const [assigning, setAssigning] = useState<string | null>(null);
  // «¿Elegís a Ana?» (ADR-0053): elegir avisa a la persona y reserva el turno,
  // así que se pregunta antes. Abrir pasa por la guarda: el segundo toque de un
  // doble toque no cae en el «Sí».
  const [porElegir, setPorElegir] = useState<PersonaPorElegir | null>(null);
  // «Elegir a otra persona»: no esperar más a quien se eligió y no confirmó.
  const [dejando, setDejando] = useState<"pregunta" | "enviando" | null>(null);
  const tapGuard = useTapGuard();
  // Recién elegido: la pantalla «¡Oído!» tapa todo y de ahí se va al chat o
  // al panel. La decisión se VE, en vez de sólo un toast sobre una pantalla
  // que ya se fue (hasta el 2026-11-20, la tarjeta subía con «Asignado» y a
  // los 1,1 s se volvía sola al panel).
  const [elegido, setElegido] = useState<{
    nombre: string;
    foto: string | null;
    confirmado: boolean;
    /** «las 15:30»: hasta cuándo puede confirmar. */
    hasta: string | null;
  } | null>(null);
  const { keyFor, clear: clearIdempotencyKey, clearSiTermino } = useIdempotencyKeys();
  // «Invitar» al lado de «Elegir» en «Recomendados» (ADR-0046): a quién ya se invitó.
  const [invitadas, setInvitadas] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!token) return;
    let cancelado = false;
    api
      .get<InvitacionDelTurno[]>(`/shifts/${shiftId}/invitations`, token)
      .then((lista) => {
        if (!cancelado) setInvitadas(new Set(lista.map((i) => i.worker_profile_id)));
      })
      .catch(() => {
        // Sin la lista, «Invitar» igual funciona: el servidor dice si ya estaba.
      });
    return () => {
      cancelado = true;
    };
  }, [token, shiftId]);
  const botonInvitar = (perfilId: string, faltaVerificar: boolean) =>
    canAssign && token && !faltaVerificar ? (
      <BotonInvitar
        shiftId={shiftId}
        workerProfileId={perfilId}
        token={token}
        invitada={invitadas.has(perfilId)}
        onInvitada={(id) => setInvitadas((prev) => new Set(prev).add(id))}
      />
    ) : undefined;

  const load = useCallback(({ silent = false }: { silent?: boolean } = {}) => {
    reloadApps({ silent });
    reloadCands({ silent });
    // Aparte de la carga principal: si falla, la pantalla igual funciona sin
    // el resumen del turno de arriba (era información nueva agregada acá, no
    // el contenido central de esta pantalla).
    if (token) {
      api
        .get<Shift>(`/shifts/${shiftId}`, token)
        .then((data) => {
          setShift(data);
          setShiftError(false);
          setShiftNotFound(false);
        })
        .catch((err) => {
          if (isNotFound(err)) {
            setShift(null);
            setShiftNotFound(true);
          } else if (!silent) {
            setShiftError(true);
          }
        });
    }
  }, [reloadApps, reloadCands, token, shiftId]);

  useEffect(() => {
    load();
  }, [load]);

  // Al día con los avisos (G1, U014): llega una postulación nueva, o se cae el
  // turno, y la lista se actualiza sola. En pausa mientras se asigna o se
  // pregunta: lo que se decide no cambia bajo el dedo.
  useLiveRefresh(load, {
    paused:
      loadingApps ||
      loadingCands ||
      assigning !== null ||
      elegido !== null ||
      porElegir !== null ||
      dejando !== null,
  });

  async function assign(profileId: string, persona: { nombre: string; foto: string | null }) {
    if (!token) return;
    setAssigning(profileId);
    try {
      // Idempotencia (product/IDEMPOTENCIA_SPEC.md): mismo intento (mismo
      // turno+candidato) reusa la key hasta que la asignación termine bien.
      const attemptKey = `${shiftId}:${profileId}`;
      const asignado = await api.post<Shift>(
        `/shifts/${shiftId}/assign`,
        { worker_profile_id: profileId },
        token,
        undefined,
        keyFor(attemptKey)
      );
      clearIdempotencyKey(attemptKey);
      // `assigning` queda puesto: detrás de «¡Oído!» nadie vuelve a elegir.
      // Carril urgente: si la persona se había ofrecido para ya, el turno
      // vuelve CONFIRMADO (no hay nada que esperar de ella).
      setElegido({
        ...persona,
        confirmado: asignado?.status === "confirmado",
        hasta: asignado ? limiteParaConfirmar(asignado) : null,
      });
    } catch (err) {
      toast(getErrorMessage(err, "No se pudo asignar"), "error");
      setAssigning(null);
      // Si falló, lo que se ve pudo haberse quedado viejo (la persona retiró su
      // postulación, el turno ya cambió): se vuelve a pedir, en silencio (VIE-01).
      load({ silent: true });
    }
  }

  async function dejarDeEsperar() {
    if (!token) return;
    setDejando("enviando");
    const attemptKey = `${shiftId}:unassign`;
    try {
      await api.post<Shift>(`/shifts/${shiftId}/unassign`, undefined, token, undefined, keyFor(attemptKey));
      clearIdempotencyKey(attemptKey);
      // En la compu, la ficha pasa a la siguiente que se puede elegir: a quien
      // se soltó la lista lo manda al final.
      const siguiente = applicants.find(
        (a) =>
          a.worker_profile_id !== shift?.worker_profile_id &&
          !isUnassigned(a) &&
          !a.falta_verificar &&
          !a.ocupado_a_esa_hora
      );
      setVerId(siguiente?.worker_profile_id ?? null);
      toast("Listo: ya podés elegir a otra persona.", "success");
    } catch (err) {
      clearSiTermino(attemptKey, err);
      toast(getErrorMessage(err, "No se pudo liberar el turno"), "error");
    } finally {
      setDejando(null);
      // También al fallar: pudo haber confirmado justo.
      load({ silent: true });
    }
  }

  // El título dice lo que la pantalla responde: cuántos levantaron la mano.
  const titulo =
    activeApplicants === 0
      ? "Candidatos"
      : activeApplicants === 1
        ? "Se postuló 1"
        : `Se postularon ${activeApplicants}`;
  // Puede pasar que nadie de la pestaña se pueda elegir todavía (falta verificar
  // la identidad, otro turno a esa hora): se dice arriba en vez de dejar la
  // lista sin botones.
  const enPantalla: { falta_verificar: boolean; ocupado_a_esa_hora?: boolean }[] =
    tab === "postulantes" ? applicants.filter((a) => !isUnassigned(a)) : candidates;
  const nadieElegible = canAssign ? porQueNoHayAQuienElegir(enPantalla) : null;
  const elegir = (id: string, nombre: string, foto: string | null) =>
    canAssign
      ? () =>
          void tapGuard.run(() =>
            setPorElegir({ id, nombre, foto, puedeIrYa: sabemosSiPuedeIrYa ? seOfrecioParaYa(id) : null })
          )
      : undefined;
  // A quién se está esperando, si el turno ya tiene a alguien elegido: el
  // detalle del turno no manda el nombre, pero está en las listas.
  const elegidaId = shift?.status === "asignado" ? shift.worker_profile_id : null;
  const nombreElegida = elegidaId
    ? firstNameOf(
        applicants.find((a) => a.worker_profile_id === elegidaId)?.full_name ??
          candidates.find((c) => c.profile_id === elegidaId)?.full_name
      )
    : null;
  const ficha = fichaId ? fichaDe(fichaId) : null;
  const barrioDelTurno = shift ? shift.city?.trim() || shift.address?.trim() || null : null;
          {/* PARA QUÉ turno son estos candidatos: un comercio con varios
              turnos abiertos puede llegar acá desde el panel, un link del
              asistente o el próximo paso de publicar. Mismo `GET /shifts/{id}`
              de siempre; el pago y la duración quedan en el panel. */}
  const turnoDelEncabezado = shift && (
            <p
              data-testid="candidatos-turno"
              className={
                compu
                  ? "encabezado-compu-bajada"
                  : "min-w-0 break-words text-[length:var(--text-fila)] font-semibold leading-snug"
              }
            >
              {compu ? <b>{SKILL_LABELS[shift.position]}</b> : SKILL_LABELS[shift.position]} ·{" "}
              {/* El horario baja entero al renglón siguiente si no entra al lado del
                  puesto; si ni así entra (320 px con la letra al 200 %), se parte adentro. */}
              <span className="inline-block">
                {formatShiftWhen(shift.start_at, shift.end_at).replace(" · ", ", ")}
              </span>
              {/* Desde `lg`, el barrio, sólo si el turno lo trae. */}
              {compu && barrioDelTurno && ` · ${barrioDelTurno}`}
            </p>
          );

  // Los avisos de arriba de la lista: el estado del turno que no cargó, que nadie se pueda elegir todavía y el turno cerrado.
  const avisos = (
    <>
      {!shift && shiftError && !turnoNoEncontrado && (
        <ErrorBanner message="No pudimos cargar el estado del turno, así que por ahora no se puede asignar." onRetry={() => load()} />
      )}
      {nadieElegible && (
        <p
          role="status"
          data-testid="nadie-verificado"
          className="mb-2 mt-2 rounded-[18px] bg-[var(--suave-campo)] p-3.5 text-sm text-ink-soft"
        >
          {nadieElegible}
        </p>
      )}
      {shift?.status === "asignado" && (
        <EsperandoAQuienElegiste
          nombre={nombreElegida}
          hasta={limiteParaConfirmar(shift, new Date(now))}
          enviando={dejando === "enviando"}
          onOtra={() => void tapGuard.run(() => setDejando("pregunta"))}
        />
      )}
      {!canAssign && shift && shift.status !== "asignado" && (
        <p
          role="status"
          data-testid="candidatos-turno-cerrado"
          className="mb-2 mt-2 rounded-[18px] bg-[var(--suave-campo)] p-3.5 text-sm text-ink-soft"
        >
          {`Este turno está ${STATUS_LABELS[shift.status as keyof typeof STATUS_LABELS]?.toLowerCase() ?? shift.status}: ya no se puede asignar a nadie.`}
        </p>
      )}
    </>
  );
  // Desde `lg`: «Si algo falla» sólo con una lista a la vista, y el reparto de columnas. Con ficha, la lista (5) y
  // la ficha (7); sin ficha (vacío, error, turno que no está) la lista ocupa el ancho y el vacío va centrado;
  // mientras carga queda en 5 para que la grilla no salte.
  const cargandoLista = tab === "postulantes" ? loadingApps : loadingCands;
  const listaConGente = !cargandoLista && !turnoNoEncontrado && idsDeLaLista.length > 0;
  const columnaIzquierda = ficha || cargandoLista ? "col-span-5" : "col-span-12";
  const claseVacio = compu ? "mt-4! mb-6" : undefined;
  const { ref: costadoRef, cabe: costadoCabe } = usePegajosa<HTMLDivElement>(ficha !== null);
  // Se publicó y no había a quién avisarle (ADR-0054): decirlo y ofrecer lo que ayuda. Eso fue al publicar; quién
  // hay ahora lo dice Recomendados, que se calcula en el momento. Si trae a alguien, manda; si no cargó, no se afirma.
  const nadieAlPublicar = canAssign && sinGenteCerca(shift);
  const vacioSinGente =
    shift && nadieAlPublicar && candsLoaded && !candsError && candidates.length === 0 ? (
      <EmptyState
        title={SIN_GENTE_CERCA}
        subtitle="Ya le avisamos al equipo de Oído. Cuando alguien se postule, aparece acá."
        primaryAction={{ label: "Compartir el turno", onClick: () => compartirTurno(shift) }}
        className={claseVacio}
      />
    ) : null;

  return (
    // Con la dirección suave desde el 2026-11-20 (ADR-0028,
    // docs/design-system/direccion-relieve.md, «Identidad por pantalla»): un
    // cielo corto con la vuelta, el turno en un renglón y el título; en la
    // hoja, la persona destacada como tarjeta (su foto con el nombre encima;
    // sin foto, el cielo hondo con sus iniciales y sus datos), «Elegir a
    // <nombre>» como único ámbar, y los demás en filas. Al elegir, «¡Oído!».
    // Del 2026-11-18 al 19 fue «con relieve» (título en brocha, el turno
    // como comanda, el destacado con el relieve del filete). El orden, quién
    // se destaca, las dos pestañas y la asignación no cambiaron.
    // ADR-0033 (2026-12-01): desde `lg` el cielo es el encabezado de una fila sobre
    // el lienzo (`.cielo-compu`: la vuelta, el título y la bajada con el turno) y
    // la hoja deja de serlo (`.hoja-tarjetas`): la lista y «Si algo falla» en
    // tarjetas a la izquierda (5 columnas) y la ficha de la persona elegida en
    // tres tarjetas a la derecha (7). El celular y la tablet siguen igual.
    <div className="estilo-suave pagina-compu pantalla-compu lienzo-compu mx-auto flex min-h-[calc(100dvh-var(--chrome-top)-var(--chrome-bottom))] max-w-md flex-col md:min-h-[calc(100dvh-var(--chrome-top))]">
      <div className="app-cielo cielo-limpio cielo-franja cielo-compu px-5 pb-12 pt-4 md:pt-6">
        {/* Una sola nube, que asoma a la derecha detrás del título (no desde `lg`). */}
        {!compu && <NubesCielo nubes={[{ forma: "a", ancho: 230, pos: { right: -90, top: 10 } }]} />}
        <div className="flex min-h-11 items-center gap-3 lg:contents">
          <Link
            href="/shifts"
            aria-label="Volver al panel"
            className={compu ? "vuelta-compu boton-compu boton-compu-sec" : "boton-vidrio h-11 w-11 shrink-0"}
          >
            <ChevronLeftIcon size={compu ? 18 : 22} />
          </Link>
          {!compu && turnoDelEncabezado}
        </div>
        <h1 className="titulo-pantalla encabezado-compu-titulo mt-3.5 break-words">{titulo}</h1>
        {compu && turnoDelEncabezado}
      </div>

      {/* La hoja sube 28 px sobre el cielo y lleva todo lo que se toca. Desde `lg` es la grilla de las tarjetas. */}
      <div className="hoja hoja-grilla hoja-tarjetas -mt-7 flex-1 px-5 pb-8 pt-3 md:flex-none md:px-6 md:pb-6 md:pt-6 lg:px-8">
        <div className={compu ? "grilla-compu items-start" : undefined}>
        <div className={compu ? `${columnaIzquierda} flex min-w-0 flex-col gap-5` : "min-w-0"}>
        <div className={compu ? "tarjeta-compu tarjeta-compu-lista" : undefined}>
        {!compu && avisos}

        {turnoNoEncontrado ? (
          <EmptyState
            icon={<UsersIcon size={28} />}
            title="No encontramos este turno"
            subtitle="Puede que el enlace esté mal o que el turno ya no esté disponible."
            primaryAction={{ label: "Volver al panel", onClick: () => router.push("/shifts") }}
            className={claseVacio}
          />
        ) : (
        <>
        <SegmentedControl
          value={tab}
          onChange={setTab}
          variante={compu ? "segmentado" : "raya"}
          options={
            compu
              ? [
                  { value: "postulantes", label: "Postulantes", count: activeApplicants },
                  { value: "recomendados", label: "Recomendados", count: candidates.length },
                ]
              : [
                  { value: "postulantes", label: `Postulantes${activeApplicants > 0 ? ` (${activeApplicants})` : ""}` },
                  { value: "recomendados", label: `Recomendados${candidates.length > 0 ? ` (${candidates.length})` : ""}` },
                ]
          }
        />
        {compu && avisos}

        {tab === "postulantes" && loadingApps && <CardSkeletons />}
        {tab === "recomendados" && loadingCands && <CardSkeletons />}

        {/* El aviso de postulantes va en las dos pestañas: es la lista principal
            y el error no puede quedar escondido tras la otra pestaña. */}
        {!loadingApps && appsError && (
          <ErrorBanner
            message={
              applicants.length > 0
                ? "No pudimos actualizar los postulantes. Te mostramos los que ya habían cargado."
                : "No pudimos cargar los postulantes. Reintentá en un momento."
            }
            onRetry={() => reloadApps()}
          />
        )}
        {tab === "recomendados" && !loadingCands && candsError && (
          <ErrorBanner
            message={
              candidates.length > 0
                ? "No pudimos actualizar los recomendados. Te mostramos los que ya habían cargado."
                : "No pudimos cargar los recomendados. Reintentá en un momento."
            }
            onRetry={() => reloadCands()}
          />
        )}
        {tab === "postulantes" && !loadingCands && candsError && (
          <p role="status" className="mt-3 text-xs text-ink-soft">
            No pudimos cargar los recomendados.{" "}
            <button
              type="button"
              onClick={() => reloadCands()}
              className="font-semibold underline underline-offset-2 hover:opacity-80"
            >
              Reintentar
            </button>
          </p>
        )}

        {tab === "postulantes" && !loadingApps && (!appsError || applicants.length > 0) && (
          <div className={compu ? "mt-3" : "mt-4"}>
            {applicants.length === 0 && nadieAlPublicar && loadingCands && !candsLoaded ? (
              <CardSkeletons />
            ) : applicants.length === 0 ? (
              vacioSinGente ?? (
                // Sin `icon`: la silueta del isotipo, como en los otros vacíos de turnos.
                <EmptyState
                  title="Todavía nadie se postuló"
                  queHacer={`${canAssign && !nadieAlPublicar && lineaDeAlcance(shift) ? `${lineaDeAlcance(shift)} ` : ""}Cuando un trabajador se postule a tu turno, aparece acá. Mientras tanto, mirá los recomendados.`}
                  className={claseVacio}
                />
              )
            ) : (
              <>
                {/* Ordenados para decidir rápido (lo hace el backend,
                    ADR-0031): primero quien tiene la confianza del local,
                    después sin faltas, experiencia en el puesto, cumplimiento
                    y calificación. El primero va en la tarjeta grande con el
                    único ámbar de la pantalla: UNA acción principal, no una
                    por persona. «Si algo falla» va DESPUÉS de la lista: antes
                    ocupaba la mitad de la pantalla antes del primer
                    postulante. */}
                {destacar && primero && (
                  <CandidatoDestacado
                    perfilId={primero.worker_profile_id}
                    nombre={primero.full_name}
                    foto={primero.photo_url}
                    verificada={primero.identidad_verificada}
                    faltaVerificar={canAssign && primero.falta_verificar}
                    puedeIrYa={Boolean(primero.se_ofrecio_para_ya)}
                    signals={primero}
                    rotulo={rotuloPrimero}
                    onElegir={elegir(primero.worker_profile_id, primero.full_name, primero.photo_url)}
                    eligiendo={assigning === primero.worker_profile_id}
                    bloqueado={assigning !== null}
                  />
                )}
                {restoPostulantes.length > 0 && (
                  <>
                    {destacar && <h2 className="titulo-seccion mt-6">También se postularon</h2>}
                    <ul className={compu ? "lista-candidatos-compu" : `space-y-2.5 ${destacar ? "mt-3" : ""}`}>
                      {restoPostulantes.map((a) => (
                        <li key={a.application_id}>
                          <CandidatoFila
                            perfilId={a.worker_profile_id}
                            nombre={a.full_name}
                            foto={a.photo_url}
                            verificada={a.identidad_verificada}
                            faltaVerificar={canAssign && a.falta_verificar}
                            ocupada={marcaOcupada(a)}
                            puedeIrYa={Boolean(a.se_ofrecio_para_ya)}
                            signals={a}
                            disponible={a.is_available}
                            // Tuvo este turno y lo dejó: va al final, con su
                            // marca, y se le puede volver a asignar (G4).
                            marca={unassignedLabel(a)}
                            motivos={motivosDe(a)}
                            rotulo={compu && primero?.application_id === a.application_id ? rotuloPrimero : null}
                            seleccionada={compu && fichaId === a.worker_profile_id}
                            onSeleccionar={compu ? () => setVerId(a.worker_profile_id) : undefined}
                            onElegir={elegir(a.worker_profile_id, a.full_name, a.photo_url)}
                            eligiendo={assigning === a.worker_profile_id}
                            bloqueado={assigning !== null}
                          />
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {!compu && mostrarGarantia && (
                  <div className="mt-6">
                    <GuaranteeCard />
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tab === "recomendados" && !loadingCands && (!candsError || candidates.length > 0) && (
          <div className={compu ? "mt-3" : "mt-4"}>
            {candidates.length === 0 ? (
              vacioSinGente ?? (
                // Sin `icon`: la silueta del isotipo, como en los otros vacíos de turnos.
                <EmptyState
                  title="Sin recomendados por ahora"
                  queHacer="Seguimos buscando gente disponible para este turno."
                  className={claseVacio}
                />
              )
            ) : (
              <>
                {/* De quién se dice la distancia (ADR-0059): sólo de quien está
                    «Disponible ahora». Del resto va la zona que eligió. */}
                <p data-testid="recomendados-distancia" className="mb-3 text-xs text-ink-soft">
                  La distancia se dice sólo de quien prendió «Disponible ahora»: es hasta donde está en
                  este momento. Del resto va la zona que eligió al registrarse.
                </p>
                {/* El primero del matching, en la tarjeta grande; los demás,
                    en filas. */}
                {!compu && (
                <CandidatoDestacado
                  perfilId={candidates[0].profile_id}
                  nombre={candidates[0].full_name}
                  foto={candidates[0].photo_url}
                  verificada={candidates[0].identidad_verificada}
                  faltaVerificar={canAssign && candidates[0].falta_verificar}
                  signals={candidates[0]}
                  rotulo="Recomendación de Oído"
                  puedeIrYa={seOfrecioParaYa(candidates[0].profile_id)}
                  onElegir={elegir(candidates[0].profile_id, candidates[0].full_name, candidates[0].photo_url)}
                  eligiendo={assigning === candidates[0].profile_id}
                  bloqueado={assigning !== null}
                  invitar={botonInvitar(candidates[0].profile_id, candidates[0].falta_verificar)}
                />
                )}
                {(compu || candidates.length > 1) && (
                  <>
                    {!compu && <h2 className="titulo-seccion mt-6">También te recomendamos</h2>}
                    <ul className={compu ? "lista-candidatos-compu" : "space-y-2.5 mt-3"}>
                      {(compu ? candidates : candidates.slice(1)).map((c, i) => (
                        <li key={c.profile_id}>
                          <CandidatoFila
                            perfilId={c.profile_id}
                            nombre={c.full_name}
                            foto={c.photo_url}
                            verificada={c.identidad_verificada}
                            faltaVerificar={canAssign && c.falta_verificar}
                            signals={c}
                            rotulo={compu && i === 0 ? "Recomendación de Oído" : null}
                            puedeIrYa={seOfrecioParaYa(c.profile_id)}
                            seleccionada={compu && fichaId === c.profile_id}
                            onSeleccionar={compu ? () => setVerId(c.profile_id) : undefined}
                            onElegir={elegir(c.profile_id, c.full_name, c.photo_url)}
                            eligiendo={assigning === c.profile_id}
                            bloqueado={assigning !== null}
                            invitar={botonInvitar(c.profile_id, c.falta_verificar)}
                          />
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {!compu && mostrarGarantia && (
                  <div className="mt-6">
                    <GuaranteeCard />
                  </div>
                )}
              </>
            )}
          </div>
        )}
        </>
        )}
        </div>
        {compu && listaConGente && mostrarGarantia && <GuaranteeCard enTarjeta />}
        </div>
        {ficha && fichaId && (
          // Desde `lg` la ficha va en el costado (7 columnas), arriba a la altura de la lista y pegada mientras
          // se recorre la lista, si entra entera en la ventana.
          <div ref={costadoRef} data-libre={costadoCabe ? undefined : ""} className="costado-compu col-span-7">
            <FichaCandidato
              perfilId={fichaId}
              nombre={ficha.nombre}
              foto={ficha.foto}
              token={token}
              onElegir={elegir(fichaId, ficha.nombre, ficha.foto)}
              faltaVerificar={ficha.faltaVerificar}
              ocupada={ficha.ocupada}
              puedeIrYa={seOfrecioParaYa(fichaId)}
              eligiendo={assigning === fichaId}
              bloqueado={assigning !== null}
            />
          </div>
        )}
        </div>
      </div>

      <ConfirmarEleccion
        persona={porElegir}
        startAt={shift?.start_at ?? null}
        bloqueado={tapGuard.locked}
        onVolver={() => setPorElegir(null)}
        onElegir={(persona) => {
          setPorElegir(null);
          void assign(persona.id, { nombre: persona.nombre, foto: persona.foto });
        }}
      />
      <DejarDeEsperar
        open={dejando === "pregunta"}
        nombre={nombreElegida}
        bloqueado={tapGuard.locked}
        onVolver={() => setDejando(null)}
        onConfirmar={() => void dejarDeEsperar()}
      />

      {elegido && (
        <OidoElegido
          nombre={elegido.nombre}
          foto={elegido.foto}
          confirmado={elegido.confirmado}
          hasta={elegido.hasta}
          local={shift?.company_name ?? null}
          fotoLocal={shift?.company_cover_url ?? shift?.company_logo_url ?? null}
          fotoLocalEsLogo={!shift?.company_cover_url && Boolean(shift?.company_logo_url)}
          detalle={shift ? `${SKILL_LABELS[shift.position]}, ${formatShiftStartPhrase(shift.start_at)}.` : null}
          chatHref={`/chats/${shiftId}`}
          panelHref="/shifts"
          onCerrar={() => router.push("/shifts")}
        />
      )}
    </div>
  );
}

/**
 * El turno ya tiene a alguien elegido que no confirmó (ADR-0053): a quién se
 * espera, hasta cuándo y la salida si el comercio no quiere esperar. Hasta el
 * 2026-12-23 decía «no se puede asignar a otra persona» y no había nada que
 * hacer hasta después de la hora de inicio.
 */
function EsperandoAQuienElegiste({
  nombre,
  hasta,
  enviando,
  onOtra,
}: {
  nombre: string | null;
  /** «las 15:30»; `null` si no hay plazo o ya se cumplió. */
  hasta: string | null;
  enviando: boolean;
  onOtra: () => void;
}) {
  return (
    <div
      role="status"
      data-testid="esperando-a-quien-elegiste"
      className="mb-2 mt-2 rounded-[18px] bg-[var(--suave-campo)] p-3.5"
    >
      <p className="text-sm font-semibold text-ink">
        {nombre ? `Esperando que ${nombre} confirme` : "Esperando que confirme la persona que elegiste"}
      </p>
      <p className="mt-0.5 text-sm text-ink-soft">
        {hasta
          ? `Tiene hasta ${hasta}. Si no contesta, el turno vuelve a buscar personal y te avisamos.`
          : "Todavía no contestó."}
      </p>
      <Button size="sm" variant="surface" className="boton-hondo mt-2.5" onClick={onOtra} loading={enviando}>
        Elegir a otra persona
      </Button>
    </div>
  );
}

export default function ShiftCandidatesPage() {
  return (
    <Suspense fallback={null}>
      <ShiftCandidatesContent />
    </Suspense>
  );
}
