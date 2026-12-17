import Link from "next/link";
import PaginaPublica, { Puntos, Seccion } from "@/components/publicas/PaginaPublica";
import { PARA_TRABAJAR, PUESTOS_PUBLICOS, metadataDe } from "@/lib/paginas-publicas";

export const metadata = metadataDe(PARA_TRABAJAR);

export default function ParaTrabajarPage() {
  return (
    <PaginaPublica pagina={PARA_TRABAJAR}>
      <Seccion>
        <p>
          Oído te permite acceder a oportunidades de trabajo eventual en gastronomía sin depender exclusivamente de
          contactos o búsquedas informales.
        </p>
        <p>Creá tu perfil profesional y conectá con establecimientos que necesitan incorporar personal para sus turnos.</p>
      </Seccion>
      <Seccion titulo="Tu perfil, tus oportunidades">
        <Puntos
          items={[
            ["Configurá tu perfil profesional.", "Seleccioná tus puestos de experiencia y tu zona de trabajo."],
            ["Accedé a nuevas oportunidades.", "Recibí notificaciones de búsquedas compatibles con tu perfil y ubicación."],
            ["Postulate directamente.", "Elegí los turnos que te interesen y enviá tu postulación desde el celular."],
            [
              "Construí tu reputación.",
              "Las reseñas y los registros de puntualidad contribuyen a tu historial profesional.",
            ],
            ["Cobrá directamente.", "Acordás las condiciones y recibís el pago del establecimiento."],
          ]}
        />
        <p>El registro y el uso de Oído para trabajadores son gratuitos.</p>
      </Seccion>
      <Seccion titulo="Puestos en los que podés trabajar">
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
      <Seccion titulo="Instalación">
        <p>
          Oído funciona como aplicación web. Podés instalarla desde el navegador de tu celular, sin descargarla desde
          una tienda de aplicaciones.
        </p>
      </Seccion>
    </PaginaPublica>
  );
}
