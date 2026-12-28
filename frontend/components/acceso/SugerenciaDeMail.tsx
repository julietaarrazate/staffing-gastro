"use client";

import { partesDeLaSugerencia } from "@/lib/mail-mal-escrito";

/**
 * «¿Quisiste decir ana@gmail.com?» debajo del campo del email del registro,
 * con «Corregir» que reemplaza lo escrito (`lib/mail-mal-escrito.ts`). Avisa,
 * no frena: quien no la toca sigue con su dirección.
 */
export default function SugerenciaDeMail({
  sugerencia,
  alCorregir,
}: {
  sugerencia: string;
  alCorregir: () => void;
}) {
  const { antes, dominio } = partesDeLaSugerencia(sugerencia);
  return (
    <p
      role="status"
      data-testid="sugerencia-mail"
      className="mt-1.5 flex flex-wrap items-center gap-x-2 text-sm text-ink-soft"
    >
      <span className="min-w-0 break-words">
        ¿Quisiste decir{" "}
        <span className="ph-no-capture text-ink">
          {antes}
          <strong>{dominio}</strong>
        </span>
        ?
      </span>
      <button
        type="button"
        onClick={alCorregir}
        className="inline-flex min-h-11 items-center font-semibold text-primary-text underline underline-offset-2"
      >
        Corregir
      </button>
    </p>
  );
}
