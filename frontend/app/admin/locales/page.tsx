"use client";

// «Para validar»: los locales que esperan que alguien los mire (ADR-0063). Una
// tarjeta abierta a la vez (la más vieja primero), así hay un solo «Validar» a
// la vista. Se decide sobre lo que se vio: el pedido lleva la dirección y el
// punto mostrados, y si el comercio los cambió el servidor contesta 409.

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import { useEsCompu } from "@/lib/use-es-compu";
import { TAP_SETTLE_MS, useTapGuard } from "@/lib/use-tap-guard";
import { cuantosEsperan, lugarRevisado, type LocalPendiente, type Lugar } from "@/lib/locales";
import { useAdminInbox } from "@/components/admin/AdminInbox";
import { AdminHeading } from "@/components/admin/AdminStats";
import BloqueAdmin, { TarjetaPapel } from "@/components/admin/BloqueAdmin";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import TarjetaLocal, { HojaRechazo } from "@/components/admin/TarjetaLocal";
import { CardSkeletons, CuadroPapel, EmptyState, ErrorBanner, Renglon, useToast } from "@/components/ui";
import { ChevronRightIcon, MapPinIcon } from "@/components/icons";

type Cola = { total: number; items: LocalPendiente[] };

/** ¿Lo que se ve es, letra por letra y punto por punto, lo que se mandaría? Es
 *  la misma comparación del servidor al decidir (contesta 409 por cualquier
 *  diferencia), más estricta que `cambioElLugar`, que perdona mayúsculas y
 *  corrimientos chicos del pin. */
function seVeIgual(a: Lugar, b: Lugar): boolean {
  return a.address === b.address && a.city === b.city && a.latitude === b.latitude && a.longitude === b.longitude;
}

const CAMBIO_MIENTRAS_MIRABAS = "El comercio cambió este local mientras lo mirabas. Miralo de nuevo antes de decidir.";
const YA_NO_ESPERA = "El local que estabas mirando ya no espera: lo resolvió otra persona o el comercio lo sacó. Este es otro.";

export default function AdminLocalesPage() {
  const { token } = useAuth();
  const compu = useEsCompu();
  const toast = useToast();
  const { reload: actualizarContadores } = useAdminInbox();
  const guarda = useTapGuard();
  const [cola, setCola] = useState<Cola | null>(null);
  const [errorDeCarga, setErrorDeCarga] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [abiertoId, setAbiertoId] = useState<string | null>(null);
  const [validando, setValidando] = useState(false);
  // La hoja de rechazar guarda el local tal como estaba al abrirla.
  const [rechazo, setRechazo] = useState<{ local: LocalPendiente; vez: number; abierta: boolean } | null>(null);
  const [rechazando, setRechazando] = useState(false);
  const [errorDeRechazo, setErrorDeRechazo] = useState<string | null>(null);
  const pedido = useRef(0);
  const traerALaVista = useRef(false);
  // El local que está abierto en pantalla, tal como se lo ve. Una recarga no
  // lo puede cambiar por otro sin avisar: se decide sobre lo que se miró.
  const mostrado = useRef<LocalPendiente | null>(null);
  // Cuando una recarga cambia lo que hay en la tarjeta abierta, los botones
  // esperan un instante desde ese momento (la guarda de los toques cuenta
  // desde que terminó la acción, y la recarga puede llegar después). Decide el
  // ref, que se consulta en el toque; el estado es para pintarlos apagados.
  const frenadoRef = useRef(false);
  const frenoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [frenado, setFrenado] = useState(false);
  const frenar = useCallback(() => {
    frenadoRef.current = true;
    setFrenado(true);
    if (frenoTimer.current !== null) clearTimeout(frenoTimer.current);
    frenoTimer.current = setTimeout(() => {
      frenoTimer.current = null;
      frenadoRef.current = false;
      setFrenado(false);
    }, TAP_SETTLE_MS);
  }, []);
  useEffect(
    () => () => {
      if (frenoTimer.current !== null) clearTimeout(frenoTimer.current);
    },
    [],
  );

  const cargar = useCallback(() => {
    if (!token) return;
    const mio = ++pedido.current;
    setErrorDeCarga(null);
    api
      .get<Cola>("/admin/locations/pending", token)
      .then((d) => {
        if (mio !== pedido.current) return;
        const antes = mostrado.current;
        const ahora = antes && d.items.find((l) => l.id === antes.id);
        if (antes && ahora) {
          // Sigue esperando: queda abierto el mismo, aunque la cola lo haya
          // movido (el servidor la ordena por último cambio). Si el comercio
          // le cambió el lugar, se avisa y los botones esperan un instante:
          // el toque que venía bajando no decide sobre lo que no se leyó.
          setAbiertoId(antes.id);
          if (!seVeIgual(antes, ahora)) {
            setAviso(CAMBIO_MIENTRAS_MIRABAS);
            frenar();
          }
        } else if (antes) {
          // Ya no está en la cola: se abre el primero, avisando y con la misma
          // espera, para que «Validar» no caiga sobre otro local.
          setAbiertoId(null);
          if (d.items.length > 0) {
            setAviso(YA_NO_ESPERA);
            frenar();
          }
        }
        setCola(d);
      })
      .catch((err) => {
        if (mio === pedido.current) setErrorDeCarga(getErrorMessage(err, "No pudimos cargar los locales"));
      });
  }, [token, frenar]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const items = cola?.items ?? [];
  const abierto = items.find((l) => l.id === abiertoId) ?? items[0] ?? null;
  useEffect(() => {
    mostrado.current = abierto;
  }, [abierto]);

  // Al abrir otro renglón la tarjeta aparece arriba: se la trae a la vista.
  useEffect(() => {
    if (!traerALaVista.current || !abierto) return;
    traerALaVista.current = false;
    const titulo = document.querySelector<HTMLElement>("[data-abierto]");
    titulo?.focus({ preventScroll: true });
    titulo?.closest("[data-testid='local-abierto']")?.scrollIntoView({ block: "nearest" });
  }, [abierto]);

  // Con la guarda, el «Validar» que aparece bajo el dedo no toma un segundo toque.
  const abrir = (id: string) =>
    void guarda.run(() => {
      traerALaVista.current = true;
      mostrado.current = items.find((l) => l.id === id) ?? null;
      // El aviso era del local que estaba abierto, no del que se elige ahora.
      setAviso(null);
      setAbiertoId(id);
    });

  /** Ya está decidido: sale de la lista, se abre el siguiente y se vuelve a pedir. */
  function sacar(id: string, mensaje: string) {
    // El que queda abierto es el siguiente: se anota ya, sin esperar al
    // próximo dibujo, porque la recarga de abajo compara contra él.
    mostrado.current = items.find((l) => l.id !== id) ?? null;
    setCola((c) => c && { total: Math.max(0, c.total - 1), items: c.items.filter((l) => l.id !== id) });
    setAbiertoId(null);
    toast(mensaje);
    actualizarContadores();
    cargar();
  }

  /** Cambió o ya no está: se cuenta y se vuelve a pedir la cola. El local
   *  sigue abierto (lo fija `cargar`): la cola lo manda al final, y sin eso el
   *  aviso quedaba encima de otro local con «Validar» a mano. */
  function desactualizado(err: unknown, local: LocalPendiente): boolean {
    if (!(err instanceof ApiError) || (err.status !== 409 && err.status !== 404)) return false;
    mostrado.current = local;
    setAbiertoId(local.id);
    setAviso(err.message);
    actualizarContadores();
    cargar();
    return true;
  }

  const validar = (local: LocalPendiente) =>
    void guarda.run(async () => {
      if (frenadoRef.current) return;
      setAviso(null);
      setValidando(true);
      try {
        await api.post(`/admin/locations/${local.id}/validate`, lugarRevisado(local), token);
        sacar(local.id, "Local validado");
      } catch (err) {
        if (!desactualizado(err, local)) setAviso(getErrorMessage(err, "No pudimos validar el local"));
      } finally {
        setValidando(false);
      }
    });

  /** Sin la guarda para mandar (acaba de abrirse la hoja y el envío se perdería
   *  sin aviso): del doble toque se ocupa `rechazando`. La guarda empieza al
   *  terminar, para el «Validar» que queda abajo. */
  async function rechazar(local: LocalPendiente, motivo: string) {
    if (rechazando) return;
    setAviso(null);
    setErrorDeRechazo(null);
    setRechazando(true);
    const cerrar = () => {
      setRechazo((r) => r && { ...r, abierta: false });
      void guarda.run(() => {});
    };
    try {
      await api.post(`/admin/locations/${local.id}/reject`, { ...lugarRevisado(local), reason: motivo }, token);
      cerrar();
      sacar(local.id, "Local rechazado");
    } catch (err) {
      if (desactualizado(err, local)) cerrar();
      else setErrorDeRechazo(getErrorMessage(err, "No pudimos rechazar el local"));
    } finally {
      setRechazando(false);
    }
  }

  const cuantos = cola ? (cola.total === 0 ? "No espera ninguno" : cuantosEsperan(cola.total)) : undefined;
  const otros = items.filter((l) => l.id !== abierto?.id);
  const tarjeta = abierto && (
    <TarjetaLocal
      key={abierto.id}
      local={abierto}
      bloqueada={guarda.locked || frenado}
      validando={validando}
      onValidar={() => validar(abierto)}
      onRechazar={() => {
        if (frenadoRef.current) return;
        setErrorDeRechazo(null);
        setRechazo((r) => ({ local: abierto, vez: (r?.vez ?? 0) + 1, abierta: true }));
      }}
    />
  );
  const renglones = (
    <ul aria-label="Otros locales que esperan" className="divide-y divide-line px-3">
      {otros.map((l) => (
        <Renglon
          key={l.id}
          data-testid="local-cerrado"
          onTocar={() => abrir(l.id)}
          icono={
            <CuadroPapel>
              <MapPinIcon size={19} />
            </CuadroPapel>
          }
          titulo={`${l.company_name} · ${l.name}`}
          detalle={`${l.address}, ${l.city}`}
          derecha={<ChevronRightIcon size={18} aria-hidden className="text-ink-soft" />}
        />
      ))}
    </ul>
  );
  const avisos = (
    <>
      {aviso && (
        <p role="alert" className="rounded-xl bg-warning-tint px-4 py-3 text-sm font-medium text-warning-text">
          {aviso}
        </p>
      )}
      {errorDeCarga && <ErrorBanner message={errorDeCarga} onRetry={cargar} />}
    </>
  );
  const vacio = (
    <EmptyState
      icon={<MapPinIcon size={34} />}
      title="No hay locales para validar"
      queHacer="Cuando un comercio cargue un local o le cambie la dirección, aparece acá."
    />
  );
  const encabezado = (
    <AdminHeading title={compu ? "Para validar" : "Locales"} subtitle={compu ? cuantos : undefined} />
  );
  const hojaDeRechazo = rechazo && (
    <HojaRechazo
      key={rechazo.vez}
      abierta={rechazo.abierta}
      nombre={rechazo.local.company_name}
      mandando={rechazando}
      error={errorDeRechazo}
      onCerrar={() => setRechazo((r) => r && { ...r, abierta: false })}
      onRechazar={(motivo) => void rechazar(rechazo.local, motivo)}
    />
  );

  if (compu) {
    return (
      <div className="admin-grilla">
        {encabezado}
        {(aviso || errorDeCarga) && <div className="admin-c12">{avisos}</div>}
        {!cola && !errorDeCarga && (
          <div className="admin-c12">
            <CardSkeletons />
          </div>
        )}
        {cola && !abierto && <TarjetaAdmin className="admin-c12">{vacio}</TarjetaAdmin>}
        {tarjeta && (
          <TarjetaAdmin className={`p-0! ${otros.length ? "admin-c7" : "admin-c8"}`}>{tarjeta}</TarjetaAdmin>
        )}
        {otros.length > 0 && <TarjetaAdmin className="admin-c5 self-start px-1! py-1!">{renglones}</TarjetaAdmin>}
        {hojaDeRechazo}
      </div>
    );
  }

  return (
    <div>
      {encabezado}
      <BloqueAdmin titulo="Para validar" bajada={cuantos} />
      <div className="mt-3 flex flex-col gap-3">
        {avisos}
        {!cola && !errorDeCarga && <CardSkeletons />}
        {cola && !abierto && vacio}
        {tarjeta && <TarjetaPapel>{tarjeta}</TarjetaPapel>}
        {otros.length > 0 && <TarjetaPapel>{renglones}</TarjetaPapel>}
      </div>
      {hojaDeRechazo}
    </div>
  );
}
