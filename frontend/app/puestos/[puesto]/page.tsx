import { notFound } from "next/navigation";
import PaginaPublica, { Puntos, Seccion } from "@/components/publicas/PaginaPublica";
import { PUESTOS_LISTA, PUESTOS_PUBLICOS, comoTrabajas, metadataDe, puestoPorSlug, servicioDePuesto } from "@/lib/paginas-publicas";

// Una página por puesto, armadas al compilar. Un puesto que no está en la
// lista da 404 (no se arma a pedido).
export const dynamicParams = false;

export function generateStaticParams() {
  return PUESTOS_PUBLICOS.map((p) => ({ puesto: p.slug }));
}

type Props = { params: Promise<{ puesto: string }> };

export async function generateMetadata({ params }: Props) {
  const puesto = puestoPorSlug((await params).puesto);
  return puesto ? metadataDe(puesto.pagina) : {};
}

export default async function PuestoPage({ params }: Props) {
  const puesto = puestoPorSlug((await params).puesto);
  if (!puesto) notFound();
  return (
    <PaginaPublica
      pagina={puesto.pagina}
      migasExtra={[{ nombre: PUESTOS_LISTA.nombre, ruta: PUESTOS_LISTA.ruta }]}
      datosExtra={[servicioDePuesto(puesto)]}
    >
      <Seccion titulo="Cómo contratar">
        <Puntos
          numerada
          items={[
            ["Publicá el turno.", "Indicá la fecha, el horario y las condiciones de contratación."],
            [
              "Recibí postulaciones.",
              "Los trabajadores que tienen experiencia en el puesto y se encuentran en la zona pueden postularse.",
            ],
            ["Seleccioná tu candidato.", "Revisá los perfiles y elegí a la persona adecuada para el servicio."],
          ]}
        />
      </Seccion>
      <Seccion titulo={`Si trabajás ${comoTrabajas(puesto)}`}>
        <p>Completá tu perfil profesional y seleccioná este puesto para acceder a oportunidades de trabajo en tu zona.</p>
      </Seccion>
    </PaginaPublica>
  );
}
