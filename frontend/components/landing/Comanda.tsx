"use client";

import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { leerPedido } from "@/lib/pedido-natural";
import { cn } from "@/lib/cn";
import BancoDeNubes from "./Nubes";
import Rotulo from "./Rotulo";
import { PEDIDO } from "./fixtures";

/**
 * "Pedilo como lo dirías" (2026-10-18): el pedido se escribe como se habla,
 * sale impreso en una comanda y cae "¡Oído!", lo que se contesta en la cocina
 * cuando entra una comanda. Es el momento de marca de la página.
 *
 * Desde el 2026-12-10 (Julieta) va sobre el cielo intenso del cierre, con el
 * título en la letra de cartel, blanca y con relieve, cuyas letras suben de a
 * una al aparecer. La comanda ya no lleva volutas ni guarda: el puesto en
 * grande, la cinta roja "¡Oído!" y, una vez impresa, el papel queda colgando
 * inclinado de la impresora y se mece.
 *
 * Se escribe sola cuando aparece el campo y se imprime cuando se ve el
 * ticket, apretando Pedir; al caer "¡Oído!" el papel da un golpecito. Vuelve
 * a pasar si la sección salió del todo. Si la persona toca el renglón,
 * escribe lo suyo y la comanda se imprime con eso. Lo lee
 * `lib/pedido-natural.ts`, en el navegador: es una demostración, el pedido
 * real lo lee la IA dentro de la app. Con "reducir movimiento" la comanda ya
 * está impresa.
 */
const EJEMPLO = PEDIDO;
const TITULO = "Pedilo como lo dirías";
// Cada palabra con el número de orden de su primera letra, para escalonar.
const PALABRAS = TITULO.split(" ").reduce<{ letras: string[]; desde: number }[]>((lista, palabra) => {
  const anterior = lista[lista.length - 1];
  lista.push({ letras: Array.from(palabra), desde: anterior ? anterior.desde + anterior.letras.length : 0 });
  return lista;
}, []);

type Comanda = { puesto: string; cuando?: string; pago?: string };

function aComanda(texto: string): Comanda | null {
  const p = leerPedido(texto);
  if (!p.puesto) return null;
  const cuando = p.dia || p.horario ? [p.dia ?? "Hoy", p.horario].filter(Boolean).join(" · ") : undefined;
  return { puesto: (p.cantidad ? `${p.cantidad} × ` : "") + p.puesto, cuando, pago: p.pago };
}

export default function Comanda() {
  const seccion = useRef<HTMLElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  // Las letras del título esperan escondidas (por CSS, sólo con JavaScript y
  // sin "reducir movimiento") y entran cuando el título sube al 70 % de la
  // pantalla: en el celular asoma abajo del inicio y, si entraran al cargar,
  // nadie las vería. "inicio" es el HTML del servidor, antes de montar.
  const [letras, setLetras] = useState<"inicio" | "quietas" | "esperan" | "entran">("inicio");
  const [texto, setTexto] = useState(EJEMPLO);
  const [comanda, setComanda] = useState<Comanda>(() => aComanda(EJEMPLO)!);
  // "quieta": impresa desde el principio (servidor, sin JS, reducir movimiento).
  const [estado, setEstado] = useState<"quieta" | "esperando" | "imprimiendo">("quieta");
  const [vuelta, setVuelta] = useState(0);
  const [faltaPuesto, setFaltaPuesto] = useState(false);
  const [sacudir, setSacudir] = useState(0);
  // Sin texto gris mientras espera la demo; el ejemplo aparece cuando la
  // persona toma el renglón.
  const [tomado, setTomado] = useState(false);
  // El demo "aprieta" Pedir antes de imprimir.
  const [apretado, setApretado] = useState(false);
  const demo = useRef(true);

  const crecer = () => {
    const t = campo.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${t.scrollHeight}px`;
  };

  const imprimir = useCallback((valor: string) => {
    const c = aComanda(valor);
    if (!c) {
      setFaltaPuesto(true);
      setSacudir((n) => n + 1);
      return;
    }
    setFaltaPuesto(false);
    setComanda(c);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setEstado("quieta");
      return;
    }
    setEstado("imprimiendo");
    setVuelta((n) => n + 1);
  }, []);

  // Dos disparadores (2026-10-23): la frase se escribe cuando el campo entra
  // en los dos tercios de arriba de la pantalla, y el ticket se imprime recién
  // cuando está visible a la mitad (si no, la frase espera escrita). Antes de
  // imprimir, la demo aprieta Pedir. Se repite sólo si la sección salió del
  // todo y vuelve; si la persona tomó el renglón, ya no.
  useEffect(() => {
    const el = seccion.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const campoEl = el.querySelector(".landing-campo");
    const ticketEl = el.querySelector("[data-comanda]");
    if (!campoEl || !ticketEl) return;
    let tic: ReturnType<typeof setInterval> | undefined;
    let timers: ReturnType<typeof setTimeout>[] = [];
    let escribiendo = false;
    let escrito = false;
    let impreso = false;
    let ticketVisible = false;
    const parar = () => {
      clearInterval(tic);
      timers.forEach(clearTimeout);
      timers = [];
      escribiendo = escrito = impreso = false;
      setApretado(false);
    };
    const preparar = () => {
      setEstado("esperando");
      setTexto("");
    };
    const intentarImprimir = () => {
      if (!demo.current || !escrito || !ticketVisible || impreso) return;
      impreso = true;
      timers.push(setTimeout(() => demo.current && setApretado(true), 420));
      timers.push(
        setTimeout(() => {
          setApretado(false);
          if (demo.current) imprimir(EJEMPLO);
        }, 560)
      );
    };
    const escribir = () => {
      if (escribiendo || escrito) return;
      escribiendo = true;
      let n = 0;
      tic = setInterval(() => {
        if (!demo.current) return clearInterval(tic);
        n += 1;
        setTexto(EJEMPLO.slice(0, n));
        if (n >= EJEMPLO.length) {
          clearInterval(tic);
          escribiendo = false;
          escrito = true;
          intentarImprimir();
        }
      }, 70);
    };
    preparar();
    const ioCampo = new IntersectionObserver(
      ([e]) => {
        if (!demo.current) return ioCampo.disconnect();
        if (e.isIntersecting) escribir();
      },
      { rootMargin: "0px 0px -35% 0px" }
    );
    const ioTicket = new IntersectionObserver(
      (entradas) => {
        if (!demo.current) return ioTicket.disconnect();
        for (const e of entradas) {
          if (e.target === ticketEl) {
            ticketVisible = e.intersectionRatio >= 0.5;
            intentarImprimir();
          } else if (!e.isIntersecting) {
            // Salió del todo: la próxima vez que vuelva, se escribe de nuevo.
            parar();
            preparar();
          }
        }
      },
      { threshold: [0, 0.5] }
    );
    ioCampo.observe(campoEl);
    ioTicket.observe(ticketEl);
    ioTicket.observe(el);
    return () => {
      ioCampo.disconnect();
      ioTicket.disconnect();
      parar();
    };
  }, [imprimir]);

  useEffect(crecer, [texto]);

  useEffect(() => {
    const el = titulo.current;
    if (!el || typeof IntersectionObserver === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setLetras("quietas");
      return;
    }
    setLetras("esperan");
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        setLetras("entran");
        io.disconnect();
      },
      { rootMargin: "0px 0px -30% 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const tomarControl = () => {
    setTomado(true);
    if (!demo.current) return;
    demo.current = false;
    setTexto("");
  };

  return (
    <section
      ref={seccion}
      id="como"
      aria-labelledby="comanda-titulo"
      data-tone="light"
      className={cn("landing-sec landing-cielo landing-pedilo scroll-mt-[var(--lht)]", estado === "esperando" && "landing-espera", estado === "imprimiendo" && "landing-imprime")}
    >
      <BancoDeNubes id="landing-pedilo" className="landing-pedilo-nubes" />
      <h2
        ref={titulo}
        id="comanda-titulo"
        aria-label={TITULO}
        className={cn(
          "landing-cartel landing-pedilo-titulo",
          letras === "quietas" && "landing-letras-quietas",
          letras === "esperan" && "landing-letras-esperan",
          letras === "entran" && "landing-letras-entran"
        )}
      >
        {PALABRAS.map(({ letras: deLaPalabra, desde }, k) => (
          <Fragment key={desde}>
            {k > 0 && " "}
            <span aria-hidden className="landing-pedilo-palabra">
              {deLaPalabra.map((letra, n) => (
                <span key={n} className="landing-pedilo-letra" style={{ "--i": desde + n } as CSSProperties}>
                  {letra}
                </span>
              ))}
            </span>
          </Fragment>
        ))}
      </h2>

      <div className="mx-auto mt-[var(--aire)] w-full max-w-[640px]">
        {/* Es una muestra: no publica nada (crítica de la landing, 2026-12-12). */}
        <Rotulo />
        <div key={sacudir} className={cn("landing-campo", sacudir > 0 && "landing-sacudida")}>
          <label htmlFor="pedido" className="sr-only">
            Tu pedido
          </label>
          <textarea
            ref={campo}
            id="pedido"
            rows={1}
            value={texto}
            placeholder={tomado ? EJEMPLO : undefined}
            onFocus={tomarControl}
            onChange={(e) => {
              setTexto(e.target.value);
              setFaltaPuesto(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                demo.current = false;
                imprimir(texto);
              }
            }}
          />
          <button
            type="button"
            className={cn("landing-btn landing-btn-tinta", apretado && "landing-apretado")}
            onClick={() => {
              demo.current = false;
              const valor = texto.trim() ? texto : EJEMPLO;
              if (!texto.trim()) setTexto(EJEMPLO);
              imprimir(valor);
            }}
          >
            <span className="landing-campo-pedir">Pedir</span> <span aria-hidden className="landing-btn-flecha">→</span>
          </button>
        </div>
        {faltaPuesto && (
          <p role="status" className="mt-2.5 text-sm text-ink-soft">
            Decí qué puesto necesitás: mozo, bartender, bachero…
          </p>
        )}
      </div>

      <div aria-hidden className="landing-impresora">
        <span className="landing-impresora-luz" />
        <span className="landing-impresora-ranura" />
      </div>
      <div data-comanda className="landing-comanda-marco">
        <div key={vuelta} className="landing-comanda-cuelga">
          <div className="landing-comanda" aria-live="polite">
            <p className="landing-comanda-tope">
              Comanda · Tu bar
            </p>
            {/* Los rótulos quedan para lectores de pantalla; a la vista van
                sólo los datos, con el puesto en grande. */}
            <dl>
              <div>
                <dt className="sr-only">Puesto</dt>
                <dd className="landing-comanda-puesto">{comanda.puesto}</dd>
              </div>
              <div>
                <dt className="sr-only">Cuándo</dt>
                <dd className={cn("landing-comanda-dato", !comanda.cuando && "landing-falta")}>{comanda.cuando ?? "Horario a coordinar"}</dd>
              </div>
              <div>
                <dt className="sr-only">Paga</dt>
                <dd className={cn("landing-comanda-dato", !comanda.pago && "landing-falta")}>{comanda.pago ?? "Paga a coordinar"}</dd>
              </div>
            </dl>
            <p className="landing-cinta">¡Oído!</p>
          </div>
        </div>
      </div>
    </section>
  );
}
