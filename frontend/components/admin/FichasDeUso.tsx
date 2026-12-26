"use client";

// «Uso y cupo» y «Se miran a mano» en el teléfono (Julieta, 2026-12-26): una
// ficha por servicio, en dos columnas, y el detalle en la hoja que sube. En
// pantallas más anchas sigue la lista (`app/admin/servicios/page.tsx`).

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import {
  anchoDeBarra,
  fraseDeUso,
  peorMedicion,
  porUrgencia,
  textoDeUso,
  type Semaforo,
  type Servicio,
  type Servicios,
} from "@/lib/servicios";
import { Sheet, Skeleton } from "@/components/ui";
import { Ficha } from "@/components/admin/AlmanaqueVencimientos";
import { BarraDeUso, PastillaSemaforo } from "@/components/admin/SemaforoServicio";

// Dos columnas; una sola si no entran dos (letra agrandada).
const GRILLA = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,max(8.5rem,calc(50%-5px))),1fr))] gap-2.5";
const BARRA: Partial<Record<Semaforo, string>> = { verde: "bg-success", amarillo: "bg-warning", rojo: "bg-danger" };
const NUMERO: Partial<Record<Semaforo, string>> = { verde: "text-success-text", amarillo: "text-warning-text", rojo: "text-danger-text" };

/** Las mismas palabras en la ficha y en su hoja. */
const palabra = (semaforo: Semaforo) => (semaforo === "sin_dato" ? "Sin lectura" : textoDeUso(semaforo));

/** Lo que se muestra en la ficha y lo que se lee en voz alta. */
function resumen(servicio: Servicio): { nombre: string; cuerpo: ReactNode } {
  const estado = palabra(servicio.semaforo).toLowerCase();
  if (!servicio.medido) {
    const que = servicio.que_mirar_corto || servicio.que_mirar;
    return {
      nombre: `${servicio.nombre}, ${estado}: ${que}`,
      // Sin texto corto (un backend anterior) va el largo, cortado.
      cuerpo: <span className="line-clamp-2 text-caption leading-snug text-ink-soft">{que}</span>,
    };
  }
  const medicion = peorMedicion(servicio);
  const porcentaje = medicion ? Math.round(medicion.porcentaje) : null;
  const que = medicion ? medicion.rotulo || medicion.nombre : "";
  return {
    nombre: medicion ? `${servicio.nombre}, ${estado}: ${porcentaje} % de ${que}` : `${servicio.nombre}, sin lectura`,
    cuerpo: (
      <span data-medidor className="block">
        {/* El estado, con palabras: no va sólo en el color. */}
        <span className="block text-caption font-bold leading-snug text-ink">
          {palabra(medicion?.semaforo ?? "sin_dato")}
        </span>
        {medicion ? (
          <span className="line-clamp-2 text-caption leading-snug text-ink-soft">
            <b className={cn("text-fila font-bold tabular-nums", NUMERO[medicion.semaforo])}>{porcentaje} %</b> · {que}
          </span>
        ) : (
          <span className="line-clamp-2 text-caption leading-snug text-ink-soft">Miralo en su panel</span>
        )}
        <span aria-hidden="true" className="mt-1.5 block h-2 overflow-hidden rounded-full bg-surface ring-1 ring-line">
          {medicion && (
            <span
              className={cn("block h-full rounded-full", BARRA[medicion.semaforo])}
              style={{ width: `${anchoDeBarra(medicion.porcentaje)}%` }}
            />
          )}
        </span>
      </span>
    ),
  };
}

function Grilla({ servicios, alTocar }: { servicios: Servicio[]; alTocar: (clave: string) => void }) {
  return (
    <ul className={GRILLA}>
      {servicios.map((servicio) => {
        const { nombre, cuerpo } = resumen(servicio);
        return (
          <li key={servicio.clave} className="flex min-w-0">
            <button
              type="button"
              data-testid={`servicio-${servicio.clave}`}
              aria-label={nombre}
              aria-haspopup="dialog"
              onClick={() => alTocar(servicio.clave)}
              className="flex min-h-[96px] w-full min-w-0 flex-col justify-between gap-2 rounded-[var(--radius-relieve)] bg-card p-3 max-[359px]:p-2.5 text-left text-ink ring-1 ring-line transition active:scale-[0.98] motion-reduce:transition-none"
            >
              <span className="flex min-w-0 items-center gap-2 max-[359px]:gap-1.5">
                <Ficha
                  servicio={servicio.nombre}
                  claves={{ [servicio.nombre]: servicio.clave }}
                  className="h-9 w-9 rounded-[10px] text-base max-[359px]:h-8 max-[359px]:w-8"
                />
                <span className="min-w-0 break-words text-sm font-extrabold leading-tight tracking-tight">{servicio.nombre}</span>
              </span>
              {cuerpo}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Todo lo que la lista dice de un servicio. */
function Detalle({ servicio, datos }: { servicio: Servicio; datos: Servicios }) {
  return (
    <div className="pb-1">
      <div className="flex items-center gap-3 pr-10">
        <Ficha
          servicio={servicio.nombre}
          claves={{ [servicio.nombre]: servicio.clave }}
          className="h-11 w-11 rounded-xl text-lg"
        />
        <div className="min-w-0">
          <h3 className="text-xl font-extrabold leading-tight text-ink">{servicio.nombre}</h3>
          <p className="text-sm text-ink-soft">
            {servicio.para_que} · {servicio.plan}
          </p>
        </div>
      </div>
      <div className="mt-3">
        <PastillaSemaforo semaforo={servicio.semaforo}>{palabra(servicio.semaforo)}</PastillaSemaforo>
      </div>
      {servicio.mediciones.length > 0 && (
        <div className="mt-4 flex flex-col gap-4">
          {servicio.mediciones.map((medicion) => (
            <BarraDeUso key={medicion.nombre} medicion={medicion} />
          ))}
        </div>
      )}
      {servicio.medido && servicio.mediciones.length === 0 && (
        <p className="mt-3 text-sm text-ink-soft">Ahora no se pudo leer el uso. Miralo en su panel.</p>
      )}
      {!servicio.medido && <p className="mt-3 text-sm text-ink">{servicio.que_mirar}</p>}
      <p className="mt-3 text-xs text-ink-soft">
        {servicio.medido
          ? `Cerca del tope desde el ${datos.aviso_porcentaje} % del cupo y al límite desde el ${datos.critico_porcentaje} %: en esos dos momentos también llega un mail.`
          : "Estos no informan su uso al panel: el aviso de cada uno se configura en su propia página."}
      </p>
      <a
        href={servicio.panel_url}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-5 flex min-h-[52px] w-full items-center justify-center rounded-[var(--radius-relieve)] bg-ink px-4 text-center font-bold text-card"
      >
        Abrir el panel de {servicio.nombre}
      </a>
    </div>
  );
}

export default function FichasDeUso({ datos, cargando }: { datos: Servicios | null; cargando: boolean }) {
  const [clave, setClave] = useState<string | null>(null);
  const servicios = datos?.servicios ?? [];
  const abierto = servicios.find((s) => s.clave === clave);
  const esqueleto = (cuantas: number) => (
    <div className={GRILLA}>
      {Array.from({ length: cuantas }, (_, i) => (
        <Skeleton key={i} className="h-24 w-full" />
      ))}
    </div>
  );

  return (
    <>
      <section className="mt-6" data-testid="servicios-medidos">
        <h2 className="text-xl font-extrabold text-ink">Uso y cupo</h2>
        {datos && (
          <p className="mt-1 text-fila leading-snug text-ink" data-testid="frase-de-uso">
            {/* El número y su «%» no se separan al cortar el renglón. */}
            {fraseDeUso(servicios).replace(/ %/g, "\u00a0%")}
          </p>
        )}
        <div className="mt-3">
          {cargando ? esqueleto(4) : <Grilla servicios={porUrgencia(servicios.filter((s) => s.medido))} alTocar={setClave} />}
        </div>
      </section>
      <section className="mt-5" data-testid="servicios-a-mano">
        <h2 className="text-xs font-bold uppercase tracking-[0.09em] text-ink-soft">Se miran a mano</h2>
        <div className="mt-2.5">
          {cargando ? esqueleto(4) : <Grilla servicios={servicios.filter((s) => !s.medido)} alTocar={setClave} />}
        </div>
      </section>
      {datos && (
        <p className="mt-3.5 text-center text-xs text-ink-soft">
          Cerca del tope desde el {datos.aviso_porcentaje} % · al límite desde el {datos.critico_porcentaje} %
        </p>
      )}
      <Sheet open={Boolean(abierto)} onClose={() => setClave(null)} etiqueta={abierto?.nombre}>
        {abierto && datos && <Detalle servicio={abierto} datos={datos} />}
      </Sheet>
    </>
  );
}
