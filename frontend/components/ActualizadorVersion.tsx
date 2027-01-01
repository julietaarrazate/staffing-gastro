"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import {
  VERSION_LOCAL,
  debeRecargar,
  leerRecargadoPor,
  marcarRecargadoPor,
  pedirVersionRemota,
} from "@/lib/version-app";

const CADA_MS = 10 * 60 * 1000;
/** Fuera de primer plano más que esto, al volver se recarga en el acto: es la
 * app que quedó abierta días. Elegir un archivo o sacar una foto lleva menos,
 * y ahí no se recarga (se perdería el formulario o la subida). */
const AUSENCIA_LARGA_MS = 15 * 60 * 1000;

const TOCABLES =
  'button, canvas, .maplibregl-marker, [role="button"], [role="radio"], [role="checkbox"], [role="switch"], [role="option"]';

/** El asistente acaba de abrir el formulario de publicar con lo que le
 * pidieron (`?ai=1`). Ese pedido se consume al abrir la pantalla: recargar ahí
 * lo pierde. Queda para el cambio de pantalla siguiente. */
function traeUnPedido(): boolean {
  return new URLSearchParams(window.location.search).get("ai") === "1";
}

/** Sin UI. Compara la versión del bundle con la servida (`/version.json`) al
 * montar, al volver a primer plano y cada ~10 min. Si hay una nueva:
 * - al montar (carga fresca, no hay nada que perder), recarga ya;
 * - si la app estuvo fuera de primer plano un buen rato, recarga al volver;
 * - si no, espera al próximo cambio de pantalla y recarga ahí, así nunca
 *   corta lo que la persona está haciendo.
 * Si la persona escribió o eligió algo en esta pantalla no se recarga en el acto en
 * ningún caso: queda para el próximo cambio de pantalla. Tampoco al abrir la
 * pantalla que recibe un pedido del asistente (`traeUnPedido`).
 * A lo sumo una recarga por versión (anti-loop en sessionStorage). También le
 * pide al service worker que busque una versión nueva. */
export default function ActualizadorVersion() {
  const pathname = usePathname();
  const pendiente = useRef<string | null>(null);
  const primeraRuta = useRef(true);
  /** Escribió en un campo o tocó un botón o un mapa (chips, fechas, un lugar) desde que entró a esta pantalla. */
  const hizoAlgo = useRef(false);

  function recargar(version: string) {
    if (marcarRecargadoPor(version)) window.location.reload();
  }

  // Cambio de pantalla con una versión nueva pendiente: recarga en la ruta nueva.
  useEffect(() => {
    hizoAlgo.current = false;
    if (primeraRuta.current) {
      primeraRuta.current = false;
      return;
    }
    if (pendiente.current && !traeUnPedido()) recargar(pendiente.current);
  }, [pathname]);

  useEffect(() => {
    if (!VERSION_LOCAL) return;
    let chequeando = false;
    /** Hubo un pedido mientras había otro en curso: no se descarta, se repite
     * al terminar (con `recargarYa` si alguno de los descartados lo pedía). */
    let repetir: { recargarYa: boolean } | null = null;
    let ocultaDesde: number | null = null;
    let vivo = true;

    async function chequear(recargarYa: boolean) {
      if (chequeando) {
        repetir = { recargarYa: recargarYa || (repetir?.recargarYa ?? false) };
        return;
      }
      chequeando = true;
      try {
        const remota = await pedirVersionRemota();
        if (!vivo) return;
        if (!remota || !debeRecargar({ local: VERSION_LOCAL, remota, yaRecargadoPor: leerRecargadoPor() })) {
          return;
        }
        if (recargarYa && !hizoAlgo.current && !traeUnPedido()) recargar(remota);
        else pendiente.current = remota;
      } finally {
        chequeando = false;
        const otra = repetir;
        repetir = null;
        if (otra && vivo) void chequear(otra.recargarYa);
      }
    }

    function alCambiarVisibilidad() {
      if (document.visibilityState !== "visible") {
        ocultaDesde = Date.now();
        return;
      }
      const ausenciaLarga = ocultaDesde !== null && Date.now() - ocultaDesde >= AUSENCIA_LARGA_MS;
      ocultaDesde = null;
      void chequear(ausenciaLarga);
      navigator.serviceWorker
        ?.getRegistration("/sw.js")
        .then((r) => r?.update())
        .catch(() => {});
    }

    function alEscribir() {
      hizoAlgo.current = true;
    }
    // Lo que se elige con botones no dispara `input`. No se distingue cuál es
    // de un formulario: de más, sólo demora la recarga hasta el próximo cambio
    // de pantalla.
    function alTocar(e: Event) {
      if (e.target instanceof Element && e.target.closest(TOCABLES)) hizoAlgo.current = true;
    }

    void chequear(true);
    // En captura: aunque el campo corte la propagación, se ve igual.
    document.addEventListener("input", alEscribir, true);
    // `pointerdown` por lo que se arrastra (el pin del local: con el dedo no hay
    // `click`); `click` por lo que se elige con el teclado.
    document.addEventListener("pointerdown", alTocar, true);
    document.addEventListener("click", alTocar, true);
    document.addEventListener("visibilitychange", alCambiarVisibilidad);
    const t = setInterval(() => void chequear(false), CADA_MS);
    return () => {
      vivo = false;
      document.removeEventListener("input", alEscribir, true);
      document.removeEventListener("pointerdown", alTocar, true);
      document.removeEventListener("click", alTocar, true);
      document.removeEventListener("visibilitychange", alCambiarVisibilidad);
      clearInterval(t);
    };
  }, []);

  return null;
}
