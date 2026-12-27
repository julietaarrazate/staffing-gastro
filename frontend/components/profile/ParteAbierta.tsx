"use client";

import type { ReactNode } from "react";
import { Modal, Sheet } from "@/components/ui";
import BloqueNegro from "@/components/ui/BloqueNegro";
import { CloseIcon } from "@/components/icons";
import { useEsCelular } from "@/lib/use-es-compu";
import estilos from "./perfil.module.css";

/**
 * Una parte del perfil abierta: en el celular, la hoja que sube; desde `md`, un
 * cartel centrado. Arriba, el bloque negro con el título en tiza y la cruz.
 * `pie` (el aviso de error y «Guardar») queda pegado abajo, a la vista aunque
 * la parte sea larga.
 */
export default function ParteAbierta({
  abierta,
  onCerrar,
  titulo,
  tiza,
  bloque,
  onGuardar,
  pie,
  ancha = false,
  children,
}: {
  abierta: boolean;
  onCerrar: () => void;
  /** El nombre del diálogo. */
  titulo: string | undefined;
  /** El título escrito en el bloque. */
  tiza: string | undefined;
  /** Lo que va en el bloque, debajo del título. */
  bloque?: ReactNode;
  onGuardar: () => void;
  pie: ReactNode;
  /** El cartel más ancho (desde `md`). */
  ancha?: boolean;
  children: ReactNode;
}) {
  const celular = useEsCelular();
  const contenido = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onGuardar();
      }}
      className="flex flex-col"
    >
      <BloqueNegro
        titulo={tiza}
        accion={
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={estilos.cruz}>
            <CloseIcon size={18} />
          </button>
        }
        className="mb-3"
      >
        {bloque}
      </BloqueNegro>
      {children}
      <div
        className={`sticky z-10 flex flex-col gap-2 bg-card pt-3 ${
          celular
            ? "-mx-5 -mb-[max(env(safe-area-inset-bottom),1.25rem)] bottom-[calc(-1*max(env(safe-area-inset-bottom),1.25rem))] px-5 pb-[max(env(safe-area-inset-bottom),1.25rem)]"
            : "-bottom-6 -mx-6 -mb-6 px-6 pb-6"
        }`}
      >
        {pie}
      </div>
    </form>
  );
  return celular ? (
    <Sheet open={abierta} onClose={onCerrar} etiqueta={titulo} cruz={false}>
      {contenido}
    </Sheet>
  ) : (
    <Modal open={abierta} onClose={onCerrar} etiqueta={titulo} ancha={ancha}>
      {contenido}
    </Modal>
  );
}
