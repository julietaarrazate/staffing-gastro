import PaginaPublica, { Seccion } from "@/components/publicas/PaginaPublica";
import { BUENOS_AIRES, metadataDe } from "@/lib/paginas-publicas";

export const metadata = metadataDe(BUENOS_AIRES);

// Sin lista de barrios ni cantidades de usuarios: no se inventan datos.
export default function BuenosAiresPage() {
  return (
    <PaginaPublica pagina={BUENOS_AIRES}>
      <Seccion>
        <p>
          Los turnos les llegan a quienes trabajan cerca del local: un turno de un barrio les llega primero a quienes
          están en ese barrio y alrededores.
        </p>
      </Seccion>
    </PaginaPublica>
  );
}
