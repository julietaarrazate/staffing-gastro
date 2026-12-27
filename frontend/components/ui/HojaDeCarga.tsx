"use client";

import type { ReactNode } from "react";
import { useEsCelular } from "@/lib/use-es-compu";
import Modal from "./Modal";
import Sheet from "./Sheet";

/**
 * Una tarea corta que se abre encima de la pantalla, como «Cargar vencimiento»:
 * en el celular, la hoja que sube; desde `md`, un cartel centrado. `pie` (el
 * aviso de error y el botón) queda pegado abajo, a la vista aunque lo de
 * adentro sea largo.
 */
export default function HojaDeCarga({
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
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onGuardar();
      }}
      className="flex flex-col gap-4 pt-1"
    >
      {children}
      <div
        className={`sticky z-10 flex flex-col gap-2 bg-card pt-2 ${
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
    <Sheet open={abierta} onClose={onCerrar} title={titulo} sigueAlTeclado>
      {contenido}
    </Sheet>
  ) : (
    <Modal open={abierta} onClose={onCerrar} title={titulo} conCruz ancha={ancha}>
      {contenido}
    </Modal>
  );
}
