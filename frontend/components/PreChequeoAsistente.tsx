"use client";

import { Button, Modal, Toggle } from "@/components/ui";

/** Un dato del chequeo previo: qué es, qué cargó el asistente y adónde se
 *  corrige. `valor` en `null` = falta completarlo. */
export interface RenglonChequeo {
  clave: string;
  etiqueta: string;
  valor: string | null;
  /** Segunda línea, más chica (el horario y el pago de un rol, por ejemplo). */
  detalle?: string | null;
  /** Qué se lista en «Falta completar» por este dato. Sin valor, si no se
   *  dice otra cosa, la etiqueta. Con valor, sólo si algo está mal (un
   *  horario que ya pasó, un rol sin pago). */
  falta?: string | string[] | null;
  onEditar?: () => void;
  /** Otra cosa del mismo dato que se corrige en otro lado. */
  otraEdicion?: { texto: string; etiqueta: string; onEditar: () => void };
  /** El texto trae otro valor para algo que la persona ya había puesto: dos
   *  botones y nada se publica hasta que elija. */
  resolver?: {
    dejar: { texto: string; onElegir: () => void };
    cambiar: { texto: string; onElegir: () => void };
    notas: string[];
  };
}

/**
 * Lo que falta completar, sacado de los mismos renglones que se muestran:
 * una sola fuente para «Falta completar» al lado de cada dato y la lista del
 * recuadro (2026-12-20: el recuadro decía «Cuándo termina» mientras el Día y
 * el Desde también figuraban sin completar). La pantalla la usa también
 * para saber si se puede publicar.
 */
export function faltanDe(renglones: RenglonChequeo[]): string[] {
  const lista = renglones.flatMap((r) => {
    const falta = r.falta ?? (r.valor === null ? r.etiqueta : null);
    if (falta === null) return [];
    return Array.isArray(falta) ? falta : [falta];
  });
  return Array.from(new Set(lista));
}

/**
 * Chequeo previo de lo que cargó el asistente (pedido de la dueña,
 * 2026-12-19: «que complete todo solo y deje un chequeo para confirmar»).
 * Muestra cada dato con su «Editar», lo que el asistente SUPUSO
 * (`assumptions`, frases fijas del servidor) y lo que falta completar. La
 * primera confirmación es «Está todo bien»: mientras falte algo no se puede
 * marcar. La segunda es `ConfirmarPublicacion`, al tocar «Publicar».
 *
 * Lo usan «Publicar turno» (turno y turno repetido) y «Publicar para un
 * evento».
 */
export default function PreChequeoAsistente({
  aviso,
  renglones,
  supuestos,
  confirmado,
  onConfirmar,
  className = "",
}: {
  /** Una línea de contexto («Armé un borrador igual a tu turno de…»). */
  aviso?: string | null;
  renglones: RenglonChequeo[];
  supuestos: string[];
  confirmado: boolean;
  onConfirmar: (valor: boolean) => void;
  className?: string;
}) {
  const faltan = faltanDe(renglones);
  const aResolver = renglones.some((r) => r.resolver);
  return (
    <section
      data-testid="pre-chequeo"
      aria-labelledby="pre-chequeo-titulo"
      className={`tarjeta-suave p-4 ${className}`}
    >
      <h2 id="pre-chequeo-titulo" className="text-body font-bold text-ink">
        Revisá lo que cargó el asistente
      </h2>
      {aviso && (
        <p data-testid="pre-chequeo-aviso" className="mt-1 text-sm text-ink-soft">
          {aviso}
        </p>
      )}

      <dl className="mt-2 divide-y divide-line">
        {renglones.map((r) => (
          <div key={r.clave} className="flex items-center gap-3 py-1">
            <dt className="w-[4.5rem] shrink-0 text-xs font-semibold text-ink-soft">{r.etiqueta}</dt>
            <dd className="min-w-0 flex-1 break-words text-sm font-semibold text-ink">
              {r.valor ?? <span className="text-warning-text">Falta completar</span>}
              {r.detalle && (
                <span className="block text-xs font-medium text-ink-soft">{r.detalle}</span>
              )}
              {r.otraEdicion && (
                <button
                  type="button"
                  onClick={r.otraEdicion.onEditar}
                  aria-label={r.otraEdicion.etiqueta}
                  className="flex min-h-11 items-center text-sm font-semibold text-primary-text underline"
                >
                  {r.otraEdicion.texto}
                </button>
              )}
              {r.resolver && (
                <div role="group" aria-label={`${r.etiqueta}: a resolver`} data-a-resolver={r.clave} className="mt-1">
                  <p className="text-xs font-bold text-warning-text">A resolver: tu texto dice otra cosa</p>
                  {r.resolver.notas.map((n) => (
                    <p key={n} className="text-xs font-medium text-ink-soft">
                      {n}
                    </p>
                  ))}
                  <div className="mt-1.5 flex flex-wrap gap-2 pb-1">
                    {[r.resolver.dejar, r.resolver.cambiar].map((opcion) => (
                      <Button key={opcion.texto} variant="surface" size="sm" className="min-h-11" onClick={opcion.onElegir}>
                        {opcion.texto}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </dd>
            {r.onEditar && !r.resolver && (
              <button
                type="button"
                onClick={r.onEditar}
                aria-label={`Editar ${r.etiqueta.toLowerCase()}`}
                className="flex min-h-11 shrink-0 items-center px-1 text-sm font-semibold text-primary-text underline"
              >
                Editar
              </button>
            )}
          </div>
        ))}
      </dl>

      {supuestos.length > 0 && (
        <div data-testid="pre-chequeo-supuestos" className="mt-3 rounded-[var(--radius-input)] bg-surface px-3 py-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wide text-ink-soft">Lo que supuse</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-sm text-ink">
            {supuestos.map((s) => (
              <li key={s} className="break-words">
                {s}
              </li>
            ))}
          </ul>
        </div>
      )}

      {faltan.length > 0 && (
        <div
          role="status"
          data-testid="pre-chequeo-faltan"
          className="mt-3 rounded-[var(--radius-input)] bg-warning-tint px-3 py-2.5 text-warning-text"
        >
          <h3 className="text-xs font-bold uppercase tracking-wide">Falta completar</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-sm font-medium">
            {faltan.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-3 flex flex-col">
        <Toggle
          label="Está todo bien"
          checked={confirmado && faltan.length === 0 && !aResolver}
          disabled={faltan.length > 0 || aResolver}
          onChange={onConfirmar}
        />
        <p className="mt-1.5 text-xs text-ink-soft">
          {aResolver
            ? "Elegí qué queda en lo marcado «A resolver»."
            : faltan.length > 0
            ? "Completá lo que falta para poder confirmar."
            : "Revisá cada dato y marcalo para poder publicar."}
        </p>
      </div>
    </section>
  );
}

/** Segunda confirmación: el resumen en una línea y «Publicar». */
export function ConfirmarPublicacion({
  open,
  titulo,
  resumen,
  publicando,
  onPublicar,
  onClose,
}: {
  open: boolean;
  titulo: string;
  resumen: string;
  publicando: boolean;
  onPublicar: () => void;
  onClose: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title={titulo}>
      <p data-testid="confirmar-resumen" className="break-words text-sm font-semibold text-ink">
        {resumen}
      </p>
      <p className="mt-1.5 text-sm text-ink-soft">Se publica tal cual lo ves acá.</p>
      <div className="mt-5 flex flex-col gap-2">
        <Button fullWidth size="lg" loading={publicando} textoCargando="Publicando…" onClick={onPublicar}>
          Sí, publicar
        </Button>
        <Button fullWidth variant="surface" disabled={publicando} onClick={onClose}>
          Volver a revisar
        </Button>
      </div>
    </Modal>
  );
}
