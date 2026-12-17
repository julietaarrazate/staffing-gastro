import Link from "next/link";
import PaginaPublica, { Puntos, Seccion } from "@/components/publicas/PaginaPublica";
import { PARA_COMERCIOS, PUESTOS_PUBLICOS, metadataDe } from "@/lib/paginas-publicas";

export const metadata = metadataDe(PARA_COMERCIOS);

export default function ParaComerciosPage() {
  return (
    <PaginaPublica pagina={PARA_COMERCIOS}>
      <Seccion>
        <p>
          La operación de un establecimiento gastronómico exige contar con personal suficiente en cada servicio. Una
          ausencia imprevista, una fecha de alta demanda o un evento pueden generar necesidades de cobertura.
        </p>
        <p>
          Con Oído podés publicar una búsqueda, llegar a trabajadores de la zona y seleccionar a la persona que mejor
          se adapte a tu necesidad.
        </p>
      </Seccion>
      <Seccion titulo="Una herramienta para gestionar tus necesidades de personal">
        <Puntos
          items={[
            [
              "Búsquedas inmediatas o programadas.",
              "Publicá turnos para cubrir necesidades urgentes o planificá con anticipación.",
            ],
            [
              "Selección basada en perfiles.",
              "Consultá experiencia, reseñas, puntualidad y estado de verificación de cada postulante.",
            ],
            [
              "Alternativas ante una ausencia.",
              "Si la persona seleccionada no se presenta, podés recurrir a otros candidatos que se hayan postulado.",
            ],
            [
              "Prioridad para tus favoritos.",
              "Los trabajadores que guardaste como favoritos reciben tus publicaciones antes que el resto.",
            ],
            [
              "Sin comisión por contratación.",
              "Acordás y pagás directamente al trabajador, sin intermediación en el pago.",
            ],
          ]}
        />
      </Seccion>
      <Seccion titulo="Perfiles disponibles">
        <p>
          Consultá los 20 puestos gastronómicos disponibles en Oído, organizados en las categorías de salón, barra,
          cocina y otros servicios.
        </p>
        <ul className="flex flex-wrap gap-2" aria-label="Puestos">
          {PUESTOS_PUBLICOS.map((p) => (
            <li key={p.slug}>
              <Link
                href={p.pagina.ruta}
                className="inline-flex min-h-[44px] items-center rounded-full bg-card px-4 text-sm font-semibold text-ink ring-1 ring-line"
              >
                {p.etiqueta}
              </Link>
            </li>
          ))}
        </ul>
      </Seccion>
    </PaginaPublica>
  );
}
