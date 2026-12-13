import PaginaPublica, { Puntos, Seccion } from "@/components/publicas/PaginaPublica";
import { PARA_TRABAJAR, metadataDe } from "@/lib/paginas-publicas";

export const metadata = metadataDe(PARA_TRABAJAR);

export default function ParaTrabajarPage() {
  return (
    <PaginaPublica pagina={PARA_TRABAJAR}>
      <Seccion>
        <Puntos
          items={[
            ["Elegís tus puestos y tu zona.", "Te avisamos cuando se publica un turno para vos."],
            ["Te postulás con un toque.", "El local ve tu perfil y elige. Si te elige, confirmás."],
            ["Tu reputación cuenta.", "Las reseñas y tu puntualidad quedan en tu perfil."],
            ["Cobrás directo.", "El local te paga como acuerden. Para trabajar no se paga nada."],
            ["No hace falta bajarla de una tienda:", "se instala desde el navegador."],
          ]}
        />
      </Seccion>
    </PaginaPublica>
  );
}
