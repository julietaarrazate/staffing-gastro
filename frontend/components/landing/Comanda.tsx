"use client";

import { useState } from "react";
import { leerPedido } from "@/lib/pedido-natural";
import { cn } from "@/lib/cn";
import Rotulo from "./Rotulo";

/**
 * La impresora de comanda del inicio (tanda 2 de la crítica, 2026-12-12).
 * Antes era la sección «Pedilo como lo dirías», debajo del inicio, con una
 * demostración que escribía sola y esperaba al scroll para imprimir; en el
 * celular dejaba un panel celeste vacío hasta que aparecía. Ahora vive en el
 * inicio, a la manera de Outfit Receipt (sólo el mecanismo, no el aspecto):
 * elegís un puesto y sale su comanda. También se puede escribir el pedido
 * como se dice; lo lee `lib/pedido-natural.ts`, en el navegador. Es una
 * muestra (por eso el rótulo): no publica nada.
 *
 * La animación (CSS, `.landing-sale`): el papel sale de la ranura en 0,48 s,
 * a saltos como una impresora térmica, y a los 0,48 s cae el sello «¡Oído!»
 * (0,22 s). Llega entera en 0,7 s. No imprime sola: al cargar ya está
 * impresa la de mozo. Elegir otro puesto a mitad corta el papel y sale el
 * nuevo (es otra comanda), y el mismo puesto otra vez no hace nada. El papel
 * tiene el alto reservado, así que imprimir no mueve nada de la página. Con
 * «reducir movimiento» cambia sin moverse.
 */

export type Puesto = {
  /** Lo que dice el botón. */
  chip: string;
  /** La palabra del título: «Encontrá tu ___». */
  palabra: string;
  /** Cómo lo nombra `leerPedido`, para marcar el botón si se escribe. */
  puesto: string;
  cuando: string;
  pago: string;
};

// Pagos y horarios de ejemplo; el de mozo es el del pedido de siempre
// (fixtures.ts, PEDIDO).
export const PUESTOS_COMANDA: Puesto[] = [
  { chip: "Mozo/a", palabra: "mozo", puesto: "Mozo/a", cuando: "Hoy · 21:00 – 02:00", pago: "$70.000" },
  { chip: "Bartender", palabra: "bartender", puesto: "Bartender", cuando: "Hoy · 20:00 – 03:00", pago: "$85.000" },
  { chip: "Bachero/a", palabra: "bachero", puesto: "Bachero/a", cuando: "Hoy · 19:00 – 00:00", pago: "$50.000" },
  { chip: "Cocinero/a", palabra: "cocinero", puesto: "Cocina", cuando: "Mañana · 18:00 – 00:00", pago: "$80.000" },
  { chip: "Barista", palabra: "barista", puesto: "Barista", cuando: "Sábado · 08:00 – 14:00", pago: "$45.000" },
];

// Corto, para que el ejemplo entre en un renglón también a 320 px.
const EJEMPLO_ESCRITO = "Un bartender el sábado";

type Papel = { puesto: string; cuando?: string; pago?: string };

function aPapel(texto: string): Papel | null {
  const p = leerPedido(texto);
  if (!p.puesto) return null;
  const cuando = p.dia || p.horario ? [p.dia ?? "Hoy", p.horario].filter(Boolean).join(" · ") : undefined;
  return { puesto: (p.cantidad ? `${p.cantidad} × ` : "") + p.puesto, cuando, pago: p.pago };
}

export default function Comanda({ onPalabra }: { onPalabra: (palabra: string) => void }) {
  const [elegido, setElegido] = useState<number | null>(0);
  const [papel, setPapel] = useState<Papel>(PUESTOS_COMANDA[0]);
  // 0: la impresa de entrada, quieta. Cada impresión nueva suma uno y el
  // papel se vuelve a montar, así la animación arranca de cero.
  const [vuelta, setVuelta] = useState(0);
  const [texto, setTexto] = useState("");
  const [faltaPuesto, setFaltaPuesto] = useState(false);
  const [sacudir, setSacudir] = useState(0);

  const imprimir = (nuevo: Papel, k: number | null) => {
    setPapel(nuevo);
    setElegido(k);
    if (k !== null) onPalabra(PUESTOS_COMANDA[k].palabra);
    setVuelta((n) => n + 1);
  };

  const elegir = (k: number) => {
    if (k === elegido) return;
    setFaltaPuesto(false);
    imprimir(PUESTOS_COMANDA[k], k);
  };

  const pedir = () => {
    const valor = texto.trim() ? texto : EJEMPLO_ESCRITO;
    if (!texto.trim()) setTexto(EJEMPLO_ESCRITO);
    const nuevo = aPapel(valor);
    if (!nuevo) {
      setFaltaPuesto(true);
      setSacudir((n) => n + 1);
      return;
    }
    setFaltaPuesto(false);
    const k = PUESTOS_COMANDA.findIndex((p) => nuevo.puesto === p.puesto);
    imprimir(nuevo, k >= 0 ? k : null);
  };

  const largo = papel.puesto.length > 11;

  return (
    <div className="landing-maquina">
      <div role="group" aria-label="Elegí un puesto" className="landing-puestos">
        {PUESTOS_COMANDA.map((p, k) => (
          <button
            key={p.chip}
            type="button"
            aria-pressed={k === elegido}
            className="landing-puesto"
            onClick={() => elegir(k)}
          >
            {p.chip}
          </button>
        ))}
      </div>

      <Rotulo className="landing-maquina-rotulo" />
      <div aria-hidden className="landing-impresora">
        <span key={vuelta} className={cn("landing-impresora-luz", vuelta > 0 && "landing-titila")} />
        <span className="landing-impresora-ranura" />
      </div>
      <div data-comanda className="landing-comanda-marco">
        <div className="landing-comanda-cuelga">
          <div key={vuelta} className={cn("landing-comanda", vuelta > 0 && "landing-sale")} aria-live="polite">
            <p className="landing-comanda-tope">Comanda · Tu bar</p>
            {/* Los rótulos quedan para lectores de pantalla; a la vista van
                sólo los datos, con el puesto en grande. */}
            <dl>
              <div>
                <dt className="sr-only">Puesto</dt>
                <dd className={cn("landing-comanda-puesto", largo && "landing-comanda-puesto-largo")}>{papel.puesto}</dd>
              </div>
              <div>
                <dt className="sr-only">Cuándo</dt>
                <dd className={cn("landing-comanda-dato", !papel.cuando && "landing-falta")}>{papel.cuando ?? "Horario a coordinar"}</dd>
              </div>
              <div>
                <dt className="sr-only">Paga</dt>
                <dd className={cn("landing-comanda-dato", !papel.pago && "landing-falta")}>{papel.pago ?? "Paga a coordinar"}</dd>
              </div>
            </dl>
            <p className="landing-cinta">¡Oído!</p>
          </div>
        </div>
      </div>

      <div className="landing-escribir">
        <label htmlFor="pedido" className="landing-escribir-pregunta">
          ¿Otro pedido? Escribilo como lo dirías
        </label>
        <div key={sacudir} className={cn("landing-campo", sacudir > 0 && "landing-sacudida")}>
          <textarea
            id="pedido"
            rows={1}
            value={texto}
            placeholder={EJEMPLO_ESCRITO}
            onChange={(e) => {
              setTexto(e.target.value);
              setFaltaPuesto(false);
              e.target.style.height = "auto";
              e.target.style.height = `${e.target.scrollHeight}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                pedir();
              }
            }}
          />
          <button type="button" className="landing-btn landing-btn-tinta" onClick={pedir}>
            <span className="landing-campo-pedir">Pedir</span> <span aria-hidden className="landing-btn-flecha">→</span>
          </button>
        </div>
        {/* El renglón existe siempre (vacío si no hace falta): así el aviso
            no empuja la página. */}
        <p role="status" className="landing-escribir-aviso">
          {faltaPuesto ? "Decí qué puesto necesitás: mozo, bartender, bachero…" : ""}
        </p>
      </div>
    </div>
  );
}
