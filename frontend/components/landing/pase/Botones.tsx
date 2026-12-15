import Link from "next/link";
import { cn } from "@/lib/cn";
import { ALTA_LOCAL, ALTA_TRABAJO } from "./datos";
import { Flecha } from "./iconos";

/**
 * Los dos únicos botones de la landing «Pase», con el mismo nombre y el mismo
 * dibujo en toda la página (2026-12-15, a pedido del diseñador: que se
 * distingan bien): «Necesito personal» va lleno, en tomate, y «Quiero
 * trabajar», en contorno. Al pasar el cursor el lleno adelanta la flecha y
 * el contorno se llena de blanco de izquierda a derecha; la flecha del lleno
 * además llama cada tanto (`.pase-flecha-llama`). Con «reducir movimiento»
 * no se mueve nada. `cta` es la marca `data-cta` de cada lugar donde aparecen.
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
        "group relative inline-flex items-center overflow-hidden rounded-xl transition-[scale,filter,color] duration-300 active:scale-[0.98] motion-reduce:transition-none",
        clase
      )}
    >
      <span className={cn("relative m-0.5 flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors duration-300", cuadro)}>
        <Flecha className="pase-flecha size-5 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transition-none" />
      </span>
      <span className="relative whitespace-nowrap px-5 py-3.5 text-base font-semibold">{texto}</span>
    </Link>
  );
}

export function NecesitoPersonal({ cta, className }: { cta: string; className?: string }) {
  return (
    <Boton href={ALTA_LOCAL} texto="Necesito personal" cta={cta} clase={cn("pase-flecha-llama bg-pase-boton text-white hover:brightness-110", className)} cuadro="bg-white/15" />
  );
}

/** `tono`: «claro» es el contorno blanco, sobre lo oscuro o sobre el tomate; «oscuro», el contorno negro, sobre el blanco. */
export function QuieroTrabajar({ cta, tono = "claro", className }: { cta: string; tono?: "claro" | "oscuro"; className?: string }) {
  return tono === "claro" ? (
    <Boton
      href={ALTA_TRABAJO}
      texto="Quiero trabajar"
      cta={cta}
      clase={cn("pase-contorno bg-black/15 text-white shadow-[inset_0_0_0_2px_#fff] backdrop-blur-xs hover:text-black", className)}
      cuadro="bg-white/15 group-hover:bg-black/10"
    />
  ) : (
    <Boton
      href={ALTA_TRABAJO}
      texto="Quiero trabajar"
      cta={cta}
      clase={cn("pase-contorno pase-contorno-negro text-black shadow-[inset_0_0_0_2px_#000] hover:text-white", className)}
      cuadro="bg-black/10 group-hover:bg-white/15"
    />
  );
}

/**
 * El link discreto al final de una sección de la portada, hacia la página
 * pública que amplía ese tema (2026-12-15: las páginas que se llaman igual que
 * una sección dejaron de repetirse en el menú y se enlazan desde acá, que es
 * también lo que sigue un buscador).
 */
export function LeerMas({ href, tono, children }: { href: string; tono: "claro" | "oscuro"; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      data-pase-leer-mas
      className={`inline-flex min-h-11 items-center gap-2 text-sm font-semibold underline decoration-1 underline-offset-4 sm:text-base ${tono === "oscuro" ? "text-white" : "text-black"}`}
    >
      {children}
      <Flecha className="size-4" />
    </Link>
  );
}
