import Link from "next/link";
import PaginaPublica, { Seccion } from "@/components/publicas/PaginaPublica";
import { GRUPOS, PUESTOS_LISTA, PUESTOS_PUBLICOS, listaDePuestos, metadataDe } from "@/lib/paginas-publicas";

export const metadata = metadataDe(PUESTOS_LISTA);

/** Los 20 puestos por grupo, cada uno con su enlace y qué hace. */
export default function PuestosPage() {
  return (
    <PaginaPublica pagina={PUESTOS_LISTA} datosExtra={[listaDePuestos()]}>
      {GRUPOS.map((grupo) => (
        <Seccion key={grupo} titulo={grupo}>
          <ul className="space-y-3">
            {PUESTOS_PUBLICOS.filter((p) => p.grupo === grupo).map((p) => (
              <li key={p.slug}>
                <Link href={p.pagina.ruta} className="font-semibold text-ink underline underline-offset-2">
                  {p.etiqueta}
                </Link>
                <span className="block text-sm">{p.queHace}</span>
              </li>
            ))}
          </ul>
        </Seccion>
      ))}
    </PaginaPublica>
  );
}
