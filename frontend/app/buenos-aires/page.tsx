import Link from "next/link";
import PaginaPublica, { Seccion } from "@/components/publicas/PaginaPublica";
import { BUENOS_AIRES, PARA_COMERCIOS, PARA_TRABAJAR, PUESTOS_PUBLICOS, metadataDe } from "@/lib/paginas-publicas";

export const metadata = metadataDe(BUENOS_AIRES);

// Sin lista de barrios ni cantidades de usuarios: no se inventan datos.
export default function BuenosAiresPage() {
  return (
    <PaginaPublica pagina={BUENOS_AIRES}>
      <Seccion>
        <p>Oído está diseñado para conectar establecimientos gastronómicos con trabajadores de su entorno.</p>
        <p>
          La ubicación es parte del proceso de búsqueda: las publicaciones priorizan a las personas que trabajan en el
          puesto solicitado y se encuentran cerca del establecimiento.
        </p>
        <p>
          La disponibilidad del servicio se amplía progresivamente según la incorporación de trabajadores y
          establecimientos en cada barrio.
        </p>
        <p>
          Si trabajás en gastronomía, mirá{" "}
          <Link href={PARA_TRABAJAR.ruta} className="font-semibold text-ink underline underline-offset-2">
            cómo encontrar turnos en CABA
          </Link>
          ; si tenés un local, mirá{" "}
          <Link href={PARA_COMERCIOS.ruta} className="font-semibold text-ink underline underline-offset-2">
            cómo conseguir personal por turno
          </Link>
          .
        </p>
      </Seccion>
      <Seccion titulo="Puestos gastronómicos en CABA">
        <ul className="flex flex-wrap gap-2" data-puestos-enlaces>
          {PUESTOS_PUBLICOS.map((p) => (
            <li key={p.slug}>
              <Link
                href={p.pagina.ruta}
                className="inline-flex min-h-[44px] items-center rounded-full bg-card px-4 text-sm font-semibold text-ink ring-1 ring-line"
              >
                {p.nombre} por turno
              </Link>
            </li>
          ))}
        </ul>
      </Seccion>
    </PaginaPublica>
  );
}
