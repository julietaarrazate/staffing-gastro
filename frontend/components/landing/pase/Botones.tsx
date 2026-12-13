import Link from "next/link";
import { cn } from "@/lib/cn";
import { ALTA_LOCAL, ALTA_TRABAJO } from "./datos";
import { Flecha } from "./iconos";

/**
 * Los dos únicos botones de la landing «Pase», con el mismo nombre en toda
 * la página: «Necesito personal» (el fuerte, en tomate) y «Quiero trabajar».
 * `cta` es la marca `data-cta` de cada lugar donde aparecen.
 */
function Boton({
  href,
  texto,
  cta,
  clase,
  cuadro,
}: {
  href: string;
  texto: string;
  cta: string;
  clase: string;
  cuadro: string;
}) {
  return (
    <Link
      href={href}
      data-cta={cta}
      className={cn(
        "group inline-flex items-center rounded-xl transition-[scale,filter] duration-300 hover:brightness-110 active:scale-[0.98] motion-reduce:transition-none",
        clase
      )}
    >
      <span className={cn("m-0.5 flex size-11 shrink-0 items-center justify-center rounded-lg", cuadro)}>
        <Flecha className="size-5 transition-transform duration-300 group-hover:translate-x-0.5" />
      </span>
      <span className="whitespace-nowrap px-5 py-3.5 text-base font-semibold">{texto}</span>
    </Link>
  );
}

export function NecesitoPersonal({ cta, className }: { cta: string; className?: string }) {
  return (
    <Boton href={ALTA_LOCAL} texto="Necesito personal" cta={cta} clase={cn("bg-pase-boton text-white", className)} cuadro="bg-white/15" />
  );
}

/** `tono`: «claro» va sobre lo oscuro (contorno blanco); «oscuro», negro lleno, sobre el tomate o el blanco. */
export function QuieroTrabajar({ cta, tono = "claro", className }: { cta: string; tono?: "claro" | "oscuro"; className?: string }) {
  return tono === "claro" ? (
    <Boton
      href={ALTA_TRABAJO}
      texto="Quiero trabajar"
      cta={cta}
      clase={cn("bg-black/45 text-white shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.55)] backdrop-blur-xs", className)}
      cuadro="bg-white/15"
    />
  ) : (
    <Boton href={ALTA_TRABAJO} texto="Quiero trabajar" cta={cta} clase={cn("bg-black text-white", className)} cuadro="bg-white text-black" />
  );
}
