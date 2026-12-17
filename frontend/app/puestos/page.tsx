import Link from "next/link";
import PaginaPublica, { Seccion } from "@/components/publicas/PaginaPublica";
import { GRUPOS, PUESTOS_LISTA, PUESTOS_PUBLICOS, metadataDe } from "@/lib/paginas-publicas";

export const metadata = metadataDe(PUESTOS_LISTA);

export default function PuestosPage() {
  return (
    <PaginaPublica pagina={PUESTOS_LISTA}>
      <Seccion>
        <p>
          Oído reúne distintos perfiles del sector gastronómico para facilitar la búsqueda de personal según las
          necesidades de cada establecimiento.
        </p>
      </Seccion>
      {GRUPOS.map((grupo) => (
        <Seccion key={grupo} titulo={grupo}>
          <ul className="flex flex-wrap gap-2">
            {PUESTOS_PUBLICOS.filter((p) => p.grupo === grupo).map((p) => (
              <li key={p.slug}>
                <Link
                  href={p.pagina.ruta}
                  className="inline-flex min-h-[44px] items-center rounded-full bg-card px-4 text-sm font-semibold text-ink ring-1 ring-line"
                >
                  {p.etiqueta}
                </Link>
              </li>
            ))}
          </ul>
        </Seccion>
      ))}
    </PaginaPublica>
  );
}
