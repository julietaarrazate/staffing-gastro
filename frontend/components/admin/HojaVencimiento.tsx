"use client";

// Cargar o editar un vencimiento en el teléfono (Julieta, 2026-12-26): una hoja
// que sube, con el servicio por su ícono. En pantallas más anchas sigue el
// diálogo de `app/admin/servicios/page.tsx`. Las validaciones son las mismas y
// el pedido lo arma la pantalla: acá sólo cambia cómo se completa.

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { leerImporte, MARCAS_SUELTAS, type Moneda, type Repite } from "@/lib/servicios";
import { Button, ErrorBanner, Sheet, TextField } from "@/components/ui";
import { Ficha } from "@/components/admin/AlmanaqueVencimientos";

export type Borrador = {
  id: string | null;
  servicio: string;
  concepto: string;
  vence: string;
  nota: string;
  /** Como se escribe en el campo («7,50»); al guardar se lee con `leerImporte`. */
  importe: string;
  moneda: Moneda;
  repite: Repite;
};

const MONEDAS: [Moneda, string][] = [["USD", "Dólares"], ["ARS", "Pesos"]];
const REPITE: [Repite, string][] = [["no", "No"], ["mensual", "Todos los meses"], ["anual", "Todos los años"]];
const DESDE = "2020-01-01";
const HASTA = "2100-12-31";
const ROTULO = "text-sm font-semibold text-ink/70";

type Campo = "servicio" | "otro" | "concepto" | "vence" | "importe";
const NOMBRE_DEL_CAMPO: Record<Campo, string> = {
  servicio: "servicio",
  otro: "servicio-otro",
  concepto: "concepto",
  vence: "vence",
  importe: "importe",
};

/** Lo que falta o está mal, en el orden de la hoja. */
function errores(borrador: Borrador, otro: boolean): Partial<Record<Campo, string>> {
  const faltan: Partial<Record<Campo, string>> = {};
  if (!otro && !borrador.servicio) faltan.servicio = "Elegí un servicio.";
  if (otro && !borrador.servicio) faltan.otro = "Escribí el nombre del servicio.";
  if (!borrador.concepto) faltan.concepto = "Escribí qué vence.";
  if (!borrador.vence) faltan.vence = "Elegí la fecha.";
  else if (borrador.vence < DESDE || borrador.vence > HASTA) faltan.vence = "Elegí una fecha entre 2020 y 2100.";
  if (leerImporte(borrador.importe) === null) faltan.importe = "Escribilo con números, por ejemplo 7,50.";
  return faltan;
}

/** Opciones que se tocan: radios de verdad, así las flechas del teclado las recorren. */
function Opciones<T extends string>({ nombre, valor, opciones, alElegir }: {
  nombre: string;
  valor: T;
  opciones: [T, string][];
  alElegir: (valor: T) => void;
}) {
  return (
    <div className="flex gap-1 rounded-[var(--radius-relieve)] bg-surface p-1 ring-1 ring-line">
      {opciones.map(([clave, texto]) => (
        <label key={clave} className="flex min-w-0 flex-1 cursor-pointer">
          <input
            type="radio"
            name={nombre}
            value={clave}
            checked={valor === clave}
            onChange={() => alElegir(clave)}
            className="peer sr-only"
          />
          <span className="flex min-h-[40px] w-full items-center justify-center rounded-lg px-2 text-center text-caption font-bold leading-tight text-ink-soft peer-checked:bg-ink peer-checked:text-card peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
            {texto}
          </span>
        </label>
      ))}
    </div>
  );
}

function OpcionDeServicio({ elegido, valor, nombre, alElegir, errorId, children }: {
  elegido: boolean;
  valor: string;
  nombre: string;
  alElegir: () => void;
  errorId?: string;
  children: ReactNode;
}) {
  return (
    <label className="flex min-w-0 cursor-pointer flex-col items-center gap-1">
      <input
        type="radio"
        name="servicio"
        value={valor}
        checked={elegido}
        onChange={alElegir}
        aria-describedby={errorId}
        className="peer sr-only"
      />
      {/* El elegido: aro, tilde y el nombre en una etiqueta llena. No va sólo en color. */}
      <span className="relative rounded-2xl p-[3px] ring-2 ring-transparent peer-checked:ring-ink peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2">
        {children}
        {elegido && (
          <span aria-hidden="true" className="absolute -right-1 -top-1 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-ink text-card ring-2 ring-card">
            <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
        )}
      </span>
      <span className={cn("max-w-full break-words rounded-md px-0.5 text-center text-xs font-semibold leading-tight", elegido ? "bg-ink text-card" : "text-ink")}>
        {nombre}
      </span>
    </label>
  );
}

type Props = {
  borrador: Borrador;
  cambiar: (borrador: Borrador) => void;
  otro: boolean;
  elegirOtro: (otro: boolean) => void;
  catalogo: { clave: string; nombre: string }[];
  /** Lo que se está mandando de este vencimiento: no se manda nada más. */
  enViaje: "guardar" | "borrar" | null;
  /** Lo que viaja es otra alta, no ésta. */
  esperaOtro: boolean;
  /** Se guardó una parte y quedan cambios: el aviso, fijo en la hoja. */
  guardadoAMedias: string | null;
  porBorrar: boolean;
  errorDelServidor: string | null;
  /** Es una edición que se había cerrado con cambios sin guardar. */
  retomado: boolean;
  alDescartar: () => void;
  alGuardar: (event: FormEvent) => void;
  alBorrar: () => void;
};

export default function HojaVencimiento({ borrador, alCerrar, ...props }: Omit<Props, "borrador"> & {
  /** `null`: la hoja está cerrada. */
  borrador: Borrador | null;
  /** Cerrar sin guardar: lo escrito de uno nuevo se conserva. */
  alCerrar: () => void;
}) {
  return (
    <Sheet
      open={borrador !== null}
      onClose={alCerrar}
      title={borrador?.id ? "Editar vencimiento" : "Cargar vencimiento"}
      sigueAlTeclado
    >
      {borrador && <Formulario borrador={borrador} {...props} />}
    </Sheet>
  );
}

function Formulario({ borrador, cambiar, otro, elegirOtro, catalogo, enViaje, esperaOtro, guardadoAMedias, porBorrar, errorDelServidor, retomado, alDescartar, alGuardar, alBorrar }: Props) {
  const sinGuardar = retomado && Boolean(borrador.id);
  const formRef = useRef<HTMLFormElement>(null);
  const id = useId();
  const [intentado, setIntentado] = useState(false);
  const [conNota, setConNota] = useState(borrador.nota !== "");
  const [pedirNota, setPedirNota] = useState(false);
  const faltan = errores(borrador, otro);
  // El importe mal escrito se avisa mientras se escribe, como en el diálogo.
  const ver = (campo: Campo) => (intentado || campo === "importe" ? faltan[campo] : undefined);
  const servicios = [...catalogo, ...MARCAS_SUELTAS];
  const claves = Object.fromEntries(servicios.map((s) => [s.nombre, s.clave]));
  const errorDeServicio = ver("servicio") ? `${id}-falta-servicio` : undefined;

  useEffect(() => {
    if (pedirNota) formRef.current?.querySelector<HTMLInputElement>('input[name="nota"]')?.focus();
  }, [pedirNota]);

  function enviar(event: FormEvent) {
    event.preventDefault();
    const primero = Object.keys(faltan)[0] as Campo | undefined;
    if (!primero) return alGuardar(event);
    setIntentado(true);
    formRef.current?.querySelector<HTMLInputElement>(`input[name="${NOMBRE_DEL_CAMPO[primero]}"]`)?.focus();
  }

  const escribir = (campo: "servicio" | "concepto" | "vence" | "importe" | "nota") => (valor: string) =>
    cambiar({ ...borrador, [campo]: valor });

  return (
    <form ref={formRef} onSubmit={enviar} noValidate className="flex flex-col gap-4 pt-1">
      {sinGuardar && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 rounded-[var(--radius-relieve)] bg-surface px-3 ring-1 ring-line">
          <p role="status" className="text-sm font-semibold text-ink">{guardadoAMedias ?? "Tenés cambios sin guardar."}</p>
          <Button variant="ghost" onClick={alDescartar} className="!px-0">
            Descartar cambios
          </Button>
        </div>
      )}
      <div>
        <p id={`${id}-servicio`} className={ROTULO}>Servicio</p>
        <div
          role="radiogroup"
          aria-labelledby={`${id}-servicio`}
          aria-invalid={errorDeServicio ? true : undefined}
          className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(4.25rem,1fr))] gap-y-2.5"
        >
          {servicios.map((s) => (
            <OpcionDeServicio
              key={s.clave}
              nombre={s.nombre}
              valor={s.nombre}
              elegido={!otro && borrador.servicio === s.nombre}
              errorId={errorDeServicio}
              alElegir={() => {
                elegirOtro(false);
                cambiar({ ...borrador, servicio: s.nombre });
              }}
            >
              <Ficha servicio={s.nombre} claves={claves} className="h-11 w-11 rounded-xl text-lg" />
            </OpcionDeServicio>
          ))}
          <OpcionDeServicio
            nombre="Otro"
            valor="__otro"
            elegido={otro}
            errorId={errorDeServicio}
            alElegir={() => {
              elegirOtro(true);
              cambiar({ ...borrador, servicio: "" });
            }}
          >
            <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-xl bg-surface text-h2 font-bold text-ink ring-1 ring-line">+</span>
          </OpcionDeServicio>
        </div>
        {errorDeServicio && (
          <p id={errorDeServicio} role="alert" className="mt-1.5 text-sm text-danger-text">{ver("servicio")}</p>
        )}
      </div>
      {otro && (
        <TextField label="¿Cuál?" name="servicio-otro" placeholder="NIC Argentina" value={borrador.servicio} onChange={escribir("servicio")} maxLength={60} error={ver("otro")} />
      )}
      <TextField label="Qué vence" name="concepto" placeholder="Dominio oido.com.ar" value={borrador.concepto} onChange={escribir("concepto")} maxLength={120} error={ver("concepto")} />
      <TextField label="Fecha de vencimiento" name="vence" type="date" value={borrador.vence} onChange={escribir("vence")} min={DESDE} max={HASTA} error={ver("vence")} />
      <div>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] items-end gap-3">
          <label className="flex flex-col gap-1.5">
            <span className={ROTULO}>Importe (opcional)</span>
            <input
              name="importe"
              inputMode="decimal"
              placeholder="7,50"
              maxLength={20}
              value={borrador.importe}
              onChange={(e) => escribir("importe")(e.target.value)}
              aria-invalid={ver("importe") ? true : undefined}
              aria-describedby={ver("importe") ? `${id}-falta-importe` : undefined}
              className="campo min-h-[48px] w-full rounded-[var(--radius-input)] bg-surface px-4 text-h3 font-bold tabular-nums text-ink outline-none ring-1 ring-line transition"
            />
          </label>
          <div role="radiogroup" aria-label="Moneda">
            <Opciones nombre="moneda" valor={borrador.moneda} opciones={MONEDAS} alElegir={(moneda) => cambiar({ ...borrador, moneda })} />
          </div>
        </div>
        {ver("importe") && (
          <p id={`${id}-falta-importe`} role="alert" className="mt-1.5 text-sm text-danger-text">{ver("importe")}</p>
        )}
      </div>
      <div role="radiogroup" aria-labelledby={`${id}-repite`}>
        <p id={`${id}-repite`} className={cn(ROTULO, "mb-1.5")}>Se repite</p>
        <Opciones nombre="repite" valor={borrador.repite} opciones={REPITE} alElegir={(repite) => cambiar({ ...borrador, repite })} />
      </div>
      {conNota ? (
        <TextField label="Nota (opcional)" name="nota" placeholder="Cómo se renueva, dónde se paga" value={borrador.nota} onChange={escribir("nota")} maxLength={300} />
      ) : (
        <button
          type="button"
          onClick={() => {
            setConNota(true);
            setPedirNota(true);
          }}
          className="min-h-[44px] self-start text-sm font-bold text-ink underline underline-offset-4"
        >
          Agregar una nota
        </button>
      )}
      {/* «Guardar» queda a la vista aunque la hoja se desplace (con el teclado abierto). */}
      <div className="sticky bottom-0 z-20 -mx-5 flex flex-col gap-2 bg-card px-5 pt-2 shadow-[0_24px_0_var(--color-card)]">
        {errorDelServidor && <ErrorBanner message={errorDelServidor} />}
        <Button type="submit" fullWidth disabled={enViaje !== null}>
          {enViaje !== "guardar" ? "Guardar" : esperaOtro ? "Esperando el anterior…" : "Guardando…"}
        </Button>
      </div>
      <div className="flex justify-center gap-4">
        {borrador.id && (
          <Button variant="ghost" disabled={enViaje !== null} onClick={alBorrar} className="!text-danger-text">
            {enViaje === "borrar" ? "Borrando…" : porBorrar ? "Sí, borrar" : "Borrar"}
          </Button>
        )}
        {!sinGuardar && (
          <Button variant="ghost" onClick={alDescartar}>
            Descartar
          </Button>
        )}
      </div>
    </form>
  );
}
