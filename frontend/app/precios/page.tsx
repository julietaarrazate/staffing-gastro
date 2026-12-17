import PaginaPublica, { Seccion } from "@/components/publicas/PaginaPublica";
import { PRECIOS, metadataDe } from "@/lib/paginas-publicas";

export const metadata = metadataDe(PRECIOS);

// Sin montos hasta que se anuncien los planes, igual que la carta de la portada.
export default function PreciosPage() {
  return (
    <PaginaPublica pagina={PRECIOS}>
      <Seccion>
        <p>
          Oído propone un modelo de acceso gratuito para trabajadores y planes de suscripción para establecimientos
          gastronómicos.
        </p>
        <p>
          La contratación y el pago de cada turno se realizan directamente entre el establecimiento y el trabajador,
          sin comisiones de Oído.
        </p>
      </Seccion>
      <Seccion titulo="Para trabajadores">
        <p>
          <strong className="font-semibold text-ink">Acceso gratuito.</strong> Crear un perfil, consultar
          oportunidades y postularse a turnos no tiene costo.
        </p>
      </Seccion>
      <Seccion titulo="Para establecimientos">
        <p>
          <strong className="font-semibold text-ink">Planes próximamente disponibles.</strong> Los planes comerciales
          para establecimientos se anunciarán próximamente.
        </p>
        <p>Podés crear tu cuenta para recibir información sobre su lanzamiento.</p>
      </Seccion>
    </PaginaPublica>
  );
}
