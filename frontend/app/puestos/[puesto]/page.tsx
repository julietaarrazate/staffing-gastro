import { notFound } from "next/navigation";
import PaginaPublica, { Puntos, Seccion } from "@/components/publicas/PaginaPublica";
import { PUESTOS_LISTA, PUESTOS_PUBLICOS, metadataDe, puestoPorSlug, servicioDePuesto } from "@/lib/paginas-publicas";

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
      <Seccion titulo="Cómo pedirlo">
        <Puntos
          numerada
          items={[
            ["Publicás el turno", "con el día, el horario y el pago."],
            ["Se postulan", `quienes trabajan ${puesto.trabajas} cerca de tu local.`],
            ["Elegís a quién sumar", "mirando el perfil, las reseñas y la puntualidad."],
          ]}
        />
      </Seccion>
      <Seccion titulo={`Si trabajás ${puesto.trabajas}`}>
        <p>Tildá {puesto.nombre.toLowerCase()} en tu perfil y te llegan los turnos cerca tuyo.</p>
      </Seccion>
    </PaginaPublica>
  );
}
