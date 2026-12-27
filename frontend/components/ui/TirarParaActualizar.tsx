"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { RefreshIcon } from "@/components/icons";
import { ALTO_ACTUALIZANDO, TIRON_QUE_ACTUALIZA, altoDelTiron, esTiron } from "@/lib/gesto-tirar";
import { paginaAgrandada } from "@/lib/pagina-agrandada";
import estilos from "./tirar.module.css";

/** Lo mínimo que se ve girar: una respuesta al instante parecería que no hizo nada. */
const SE_VE_MS = 500;

/**
 * Tirar la pantalla hacia abajo para actualizar, como en el correo. Sólo con el
 * dedo y sólo arriba de todo. Es un atajo: la pantalla que lo usa **tiene que
 * mostrar un botón que haga lo mismo**, para quien no lo descubre, usa teclado o
 * lector de pantalla. Por eso el indicador no se anuncia.
 */
export default function TirarParaActualizar({
  alActualizar,
  children,
}: {
  /** Vuelve a pedir los datos; se queda girando hasta que termina. */
  alActualizar: () => Promise<unknown>;
  children: ReactNode;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const indicador = useRef<HTMLDivElement>(null);
  const [texto, setTexto] = useState<"tirar" | "soltar" | "actualizando">("tirar");
  const accion = useRef(alActualizar);
  useEffect(() => {
    accion.current = alActualizar;
  }, [alActualizar]);

  useEffect(() => {
    // Toda la pantalla, no sólo la lista: con una lista corta el dedo cae abajo.
    const zona: HTMLElement | null = caja.current?.closest("main") ?? caja.current;
    const tira = indicador.current;
    if (!zona || !tira) return;
    let desde: { x: number; y: number } | null = null;
    let tirando = false;
    let ocupado = false;
    let alto = 0;
    let vivo = true;

    const poner = (nuevo: number, suave: boolean) => {
      alto = nuevo;
      tira.toggleAttribute("data-suave", suave);
      tira.toggleAttribute("data-abierto", nuevo > 0);
      tira.style.height = `${nuevo}px`;
      tira.style.setProperty("--giro", `${Math.round(nuevo * 5)}deg`);
    };
    const soltarTodo = () => {
      desde = null;
      tirando = false;
    };
    const empezar = (e: TouchEvent) => {
      // Un segundo dedo a mitad del tirón: se cierra, no queda la lista corrida.
      if (tirando) poner(0, true);
      soltarTodo();
      if (ocupado || e.touches.length !== 1 || window.scrollY > 0 || paginaAgrandada()) return;
      desde = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    };
    const mover = (e: TouchEvent) => {
      if (!desde) return;
      const dx = e.touches[0].clientX - desde.x;
      const dy = e.touches[0].clientY - desde.y;
      // El primer movimiento decide; si el navegador ya está moviendo la página, es suyo.
      if (e.touches.length !== 1 || (!tirando && !esTiron(dx, dy)) || !e.cancelable) {
        if (tirando) poner(0, true);
        soltarTodo();
        return;
      }
      tirando = true;
      e.preventDefault();
      poner(altoDelTiron(dy), false);
      setTexto(alto >= TIRON_QUE_ACTUALIZA ? "soltar" : "tirar");
    };
    const soltar = async (e: TouchEvent) => {
      if (!tirando) return soltarTodo();
      soltarTodo();
      if (e.type === "touchcancel" || alto < TIRON_QUE_ACTUALIZA) return poner(0, true);
      ocupado = true;
      setTexto("actualizando");
      poner(ALTO_ACTUALIZANDO, true);
      await Promise.allSettled([accion.current(), new Promise((listo) => setTimeout(listo, SE_VE_MS))]);
      if (!vivo) return;
      ocupado = false;
      poner(0, true);
    };

    zona.addEventListener("touchstart", empezar, { passive: true });
    zona.addEventListener("touchmove", mover, { passive: false });
    zona.addEventListener("touchend", soltar);
    zona.addEventListener("touchcancel", soltar);
    return () => {
      vivo = false;
      zona.removeEventListener("touchstart", empezar);
      zona.removeEventListener("touchmove", mover);
      zona.removeEventListener("touchend", soltar);
      zona.removeEventListener("touchcancel", soltar);
    };
  }, []);

  return (
    <div ref={caja}>
      <div ref={indicador} aria-hidden="true" data-testid="tirar-indicador" data-estado={texto} className={estilos.indicador}>
        <RefreshIcon size={20} className={estilos.giro} />
        <span>
          {texto === "actualizando" ? "Actualizando…" : texto === "soltar" ? "Soltá para actualizar" : "Tirá para actualizar"}
        </span>
      </div>
      {children}
    </div>
  );
}
