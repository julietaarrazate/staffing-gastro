import PaginaPublica, { Seccion } from "@/components/publicas/PaginaPublica";
import { PRECIOS, metadataDe } from "@/lib/paginas-publicas";

export const metadata = metadataDe(PRECIOS);

// Sin montos hasta que se anuncien los planes; durante la beta no se cobra, como dice «Mi plan» (2026-12-21).
export default function PreciosPage() {
  return (
    <PaginaPublica pagina={PRECIOS}>
      <Seccion titulo="Sin comisión por turno">
        <p>
          La contratación y el pago de cada turno se realizan directamente entre el establecimiento y el trabajador.
          Oído no cobra comisión por turno, no descuenta nada de lo que cobra quien trabaja y no maneja ese dinero.
        </p>
      </Seccion>
      <Seccion titulo="Para quien trabaja: gratis">
        <p>
          <strong className="font-semibold text-ink">Acceso gratuito.</strong> Crear un perfil, consultar
          oportunidades y postularse a turnos no tiene costo.
        </p>
      </Seccion>
      <Seccion titulo="Para los locales: planes por suscripción">
        <p>
          <strong className="font-semibold text-ink">Durante la beta no se cobra.</strong> Después, Oído va a ofrecer
          planes mensuales para establecimientos, sin comisión por turno.
        </p>
        <p>Podés crear tu cuenta para recibir información sobre su lanzamiento.</p>
      </Seccion>
    </PaginaPublica>
  );
}
