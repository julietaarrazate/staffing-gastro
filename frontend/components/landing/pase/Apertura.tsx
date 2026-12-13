"use client";

import { useEffect, useRef, useState } from "react";

const BLOQUE = 10;
const DURA = 1800;
/** Si la página tardó más que esto en estar lista, no hay apertura: se muestra directo. */
const TARDE = 2600;
/** La apertura va una vez por carga: al volver a «/» desde otra pantalla de la app no se repite. */
let yaAbrio = false;

/**
 * La apertura: un círculo de borde ruidoso que destapa la página desde el
 * centro (la «explosión» de la plantilla, Julieta, 2026-12-13).
 *
 * El telón negro sale ya puesto en el HTML del servidor, para que la página
 * no se vea un instante y después se tape. Si el navegador tarda en
 * arrancar, o no tiene JavaScript, el telón se va solo a los 3 segundos
 * (`.pase-apertura` en globals.css). Con «reducir movimiento» no hay telón.
 * No frena los toques: lo de abajo ya se puede usar.
 */
export default function Apertura() {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const [estado, setEstado] = useState<"telon" | "abriendo" | "yendose" | "listo">(() => (yaAbrio ? "listo" : "telon"));

  useEffect(() => {
    if (yaAbrio) return;
    const canvas = lienzo.current;
    const ctx = canvas?.getContext("2d");
    const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let espera: ReturnType<typeof setTimeout> | undefined;
    const irse = () => {
      yaAbrio = true;
      setEstado("yendose");
      espera = setTimeout(() => setEstado("listo"), 400);
    };

    if (!canvas || !ctx || quieto || performance.now() > TARDE) {
      irse();
      return () => clearTimeout(espera);
    }

    const medir = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    medir();
    window.addEventListener("resize", medir);

    const aro = Array.from({ length: 360 }, (_, i) => ({
      angulo: (2 * Math.PI * i) / 360 + (Math.random() - 0.5) * 0.02,
      factor: 0.85 + Math.random() * 0.3,
    }));

    const inicio = performance.now();
    const cuadro = (ahora: number) => {
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const radioMax = Math.sqrt(w * w + h * h) / 2;
      const t = Math.min((ahora - inicio) / DURA, 1);
      const suave = 1 - Math.pow(1 - t, 3);
      const radio = suave * (radioMax + BLOQUE * 3);

      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);

      ctx.globalCompositeOperation = "destination-out";
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(0, radio - BLOQUE * 2), 0, Math.PI * 2);
      ctx.fill();

      for (const b of aro) {
        const r = radio * b.factor;
        ctx.fillRect(cx + Math.cos(b.angulo) * r - BLOQUE / 2, cy + Math.sin(b.angulo) * r - BLOQUE / 2, BLOQUE, BLOQUE);
      }
      const chico = BLOQUE * 0.8;
      for (let i = 0; i < 180; i++) {
        const angulo = (2 * Math.PI * i) / 180;
        const r = radio * (0.92 + Math.random() * 0.12);
        ctx.fillRect(cx + Math.cos(angulo) * r - chico / 2, cy + Math.sin(angulo) * r - chico / 2, chico, chico);
      }

      // El primer cuadro ya está dibujado: recién ahí el telón pasa a ser el lienzo.
      setEstado((e) => (e === "telon" ? "abriendo" : e));
      if (t < 1) raf = requestAnimationFrame(cuadro);
      else irse();
    };
    raf = requestAnimationFrame(cuadro);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(espera);
      window.removeEventListener("resize", medir);
    };
  }, []);

  if (estado === "listo") return null;
  return (
    <div aria-hidden data-estado={estado} className="pase-apertura">
      <canvas ref={lienzo} className="block size-full" />
    </div>
  );
}
