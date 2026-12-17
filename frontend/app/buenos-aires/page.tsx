import PaginaPublica, { Seccion } from "@/components/publicas/PaginaPublica";
import { BUENOS_AIRES, metadataDe } from "@/lib/paginas-publicas";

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
      </Seccion>
    </PaginaPublica>
  );
}
