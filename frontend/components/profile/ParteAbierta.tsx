"use client";

import type { ReactNode } from "react";
import { Modal, Sheet } from "@/components/ui";
import { useEsCelular } from "@/lib/use-es-compu";

/**
 * Una parte del perfil abierta: en el celular, la hoja que sube; desde `md`, un
 * cartel centrado. `pie` (el aviso de error y «Guardar») queda pegado abajo, a
 * la vista aunque la parte sea larga.
 */
export default function ParteAbierta({
  abierta,
  onCerrar,
  titulo,
  onGuardar,
  pie,
  ancha = false,
  children,
}: {
  abierta: boolean;
  onCerrar: () => void;
  titulo: string | undefined;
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
    <Sheet open={abierta} onClose={onCerrar} title={titulo}>
      {contenido}
    </Sheet>
  ) : (
    <Modal open={abierta} onClose={onCerrar} title={titulo} conCruz ancha={ancha}>
      <div className="mt-2">{contenido}</div>
    </Modal>
  );
}
