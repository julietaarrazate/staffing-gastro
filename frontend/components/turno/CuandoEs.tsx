"use client";

import type { MouseEvent } from "react";
import { BloqueNegro, BotonPaso } from "@/components/ui";
import { cn } from "@/lib/cn";
import { CalendarIcon, MoonIcon, SunIcon, SunsetIcon } from "@/components/icons";
import {
  FRANJAS,
  correrEntrada,
  correrHora,
  esDia,
  esHora,
  cuantoFalta,
  diaCompleto,
  diaCorto,
  franjaDe,
  numeroDeDia,
  sumarDias,
  type Cuando,
} from "@/lib/cuando";
import { useHoy } from "@/lib/use-hoy";
import HojitaFecha from "./HojitaFecha";
import estilos from "./cuando.module.css";

const ICONOS = { mediodia: SunIcon, tarde: SunsetIcon, noche: MoonIcon } as const;

/** En la compu un campo transparente no abre solo su selector. */
function abrirSelector(e: MouseEvent<HTMLInputElement>) {
  try {
    e.currentTarget.showPicker();
  } catch {
    // Sin `showPicker` (o ya abierto) queda el comportamiento del teléfono.
  }
}

interface Props {
  valor: Cuando;
  onCambiar: (valor: Cuando) => void;
  /** Prefijo de los ids de las partes (`-dia`, `-entra`, `-sale`). */
  id: string;
  /** Duración, si el horario cierra: va a la derecha del título. */
  minutos?: number | null;
  /** Qué está mal, ya en castellano. */
  errores?: (string | null)[];
}

/**
 * «¿Cuándo?» tocando: el día en una tira o con el calendario del teléfono, a
 * qué hora entran y salen con − y + (o tocando la hora), y las franjas de
 * siempre. Si sale antes de lo que entra, termina al día siguiente.
 */
export default function CuandoEs({ valor, onCambiar, id, minutos, errores = [] }: Props) {
  const { dia, entra, sale } = valor;
  const hoy = useHoy();
  const horas = minutos ? (minutos / 60).toLocaleString("es-AR", { maximumFractionDigits: 2 }) : null;
  const terminaOtroDia = !!entra && !!sale && sale < entra;

  return (
    <BloqueNegro
      titulo="¿Cuándo?"
      className={estilos.bloque}
      accion={
        horas && (
          <p className="text-right leading-none" data-testid="horas-evento">
            <span className="block text-[34px] font-black tracking-tight">{horas} </span>
            <span className="text-[10.5px] font-extrabold uppercase tracking-widest text-white/75">
              {minutos === 60 ? "hora" : "horas"}
            </span>
          </p>
        )
      }
    >
      <div data-theme="light" className={estilos.taco}>
        <div id={`${id}-dia`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <HojitaFecha dia={dia} />
            <p className="min-w-[min(7rem,100%)] flex-1" aria-live="polite">
              <span className="block text-[0.9375rem] font-extrabold leading-tight first-letter:uppercase">
                {dia ? diaCompleto(dia) : "Elegí el día"}
              </span>
              {dia && hoy && <span className="block text-[0.78rem] text-ink-soft">{cuantoFalta(dia, hoy)}</span>}
            </p>
            <span className={cn(estilos.otroDia, "ml-auto")}>
              <CalendarIcon size={19} />
              <input
                type="date"
                aria-label="Elegir otro día"
                value={dia}
                min={hoy || undefined}
                max="9999-12-31"
                // Borrar desde el selector no borra lo elegido.
                onChange={(e) => esDia(e.target.value) && onCambiar({ ...valor, dia: e.target.value })}
                onClick={abrirSelector}
                className={estilos.encima}
              />
            </span>
          </div>
          {hoy && (
            <div role="group" aria-label="Próximos días" className={estilos.tira}>
              {Array.from({ length: 5 }, (_, i) => sumarDias(hoy, i)).map((d, i) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={d === dia}
                  aria-label={`${i === 0 ? "Hoy" : diaCorto(d)} ${numeroDeDia(d)}, ${diaCompleto(d)}`}
                  onClick={() => onCambiar({ ...valor, dia: d })}
                  className={estilos.dia}
                >
                  <span className="text-[0.66rem] font-extrabold uppercase">{i === 0 ? "Hoy" : diaCorto(d)}</span>
                  <span className="text-lg font-black">{numeroDeDia(d)}</span>
                  {i === 0 && <span className={estilos.punto} aria-hidden="true" />}
                </button>
              ))}
            </div>
          )}
        </div>

        <Horas valor={valor} onCambiar={onCambiar} id={id} />

        <p className="flex items-center justify-center gap-1.5 text-center text-[0.8rem] font-extrabold" aria-live="polite">
          {terminaOtroDia && (
            <span className="mt-2 inline-flex items-center gap-1.5" data-testid="termina-otro-dia">
              <MoonIcon size={14} className="shrink-0" />
              {dia ? `Termina el ${diaCompleto(sumarDias(dia, 1))}` : "Termina al día siguiente"}
            </span>
          )}
        </p>
        {errores.filter(Boolean).map((error) => (
          <p key={error} role="alert" className="mt-2 text-center text-sm font-semibold text-danger-text">
            {error}
          </p>
        ))}

        <div role="group" aria-label="Horarios de siempre" className={estilos.franjas}>
          {FRANJAS.map((f) => {
            const Icono = ICONOS[f.id];
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={franjaDe(entra, sale) === f.id}
                onClick={() => onCambiar({ ...valor, entra: f.entra, sale: f.sale })}
                className={estilos.franja}
              >
                <Icono size={16} />
                {f.nombre}
              </button>
            );
          })}
        </div>
      </div>
    </BloqueNegro>
  );
}

/** «Entra» y «Sale»: la hora grande (tocarla abre el reloj del teléfono) con
 *  − y + de media hora. */
export function Horas({
  valor,
  onCambiar,
  id,
  nombre,
}: Pick<Props, "valor" | "onCambiar" | "id"> & {
  /** El puesto, cuando no es el horario de todo el evento. */
  nombre?: string;
}) {
  const para = nombre ? `, ${nombre}` : "";
  const extremo = (cual: "entra" | "sale", rotulo: string, verbo: string) => {
    const hora = valor[cual];
    // Sin hora todavía, el primer toque parte de la noche (o de cuatro horas
    // después de entrar): queda a la vista y se sigue corrigiendo.
    const base = cual === "entra" ? "20:00" : valor.entra ? correrHora(valor.entra, 240) : "00:00";
    const correr = (minutos: number) => {
      if (!hora) onCambiar({ ...valor, [cual]: base });
      else if (cual === "entra") onCambiar(correrEntrada(valor, minutos));
      else onCambiar({ ...valor, sale: correrHora(hora, minutos) });
    };
    return (
      <div id={`${id}-${cual}`} className={estilos.caja}>
        <p className="text-[0.66rem] font-extrabold uppercase tracking-widest">{rotulo}</p>
        <div className={estilos.hora}>
          <span aria-live="polite">{hora || "--:--"}</span>
          <input
            type="time"
            aria-label={nombre ? `${rotulo} este puesto` : rotulo}
            value={hora}
            onChange={(e) => {
              const elegida = e.target.value.slice(0, 5);
              if (esHora(elegida)) onCambiar({ ...valor, [cual]: elegida });
            }}
            onClick={abrirSelector}
            className={estilos.encima}
          />
        </div>
        <div className="flex justify-center gap-2">
          <BotonPaso signo="menos" aria-label={`${verbo} media hora antes${para}`} onClick={() => correr(-30)} />
          <BotonPaso signo="mas" aria-label={`${verbo} media hora después${para}`} onClick={() => correr(30)} />
        </div>
      </div>
    );
  };
  return (
    <div className={estilos.horas}>
      {extremo("entra", "Entra", "Entrar")}
      {extremo("sale", "Sale", "Salir")}
    </div>
  );
}

/** La versión corta, para el horario propio de un puesto: las horas y, si es
 *  otro, el día. */
export function CuandoCorto({ valor, onCambiar, id, nombre }: Pick<Props, "valor" | "onCambiar" | "id"> & { nombre: string }) {
  const hoy = useHoy();
  const { dia, entra, sale } = valor;
  return (
    <div data-theme="light" className="rounded-[14px] bg-card p-2 text-ink">
      <Horas valor={valor} onCambiar={onCambiar} id={id} nombre={nombre} />
      <div id={`${id}-dia`} className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="min-w-[min(8rem,100%)] flex-1 text-sm font-bold">
          <span className="block first-letter:uppercase">{dia ? diaCompleto(dia) : "Elegí el día"}</span>
          {!!entra && !!sale && sale < entra && dia && (
            <span className="block text-xs font-semibold text-ink-soft">Termina el {diaCompleto(sumarDias(dia, 1))}</span>
          )}
        </p>
        <span className={cn(estilos.otroDia, "ml-auto")}>
          <CalendarIcon size={19} />
          <input
            type="date"
            aria-label="Día de este puesto"
            value={dia}
            min={hoy || undefined}
            max="9999-12-31"
            onChange={(e) => esDia(e.target.value) && onCambiar({ ...valor, dia: e.target.value })}
            onClick={abrirSelector}
            className={estilos.encima}
          />
        </span>
      </div>
    </div>
  );
}
