import Link from "next/link";
import { notFound } from "next/navigation";
import PaginaPublica, { Puntos, Seccion } from "@/components/publicas/PaginaPublica";
import {
  PARA_COMERCIOS,
  PARA_TRABAJAR,
  PUESTOS_LISTA,
  PUESTOS_PUBLICOS,
  comoTrabajas,
  metadataDe,
  puestoPorSlug,
  puestosDelGrupo,
  servicioDePuesto,
} from "@/lib/paginas-publicas";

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

const ENLACE = "font-semibold text-ink underline underline-offset-2";

/**
 * Primero quien trabaja (tareas, qué piden, cómo es el turno), después el
 * local, y al final los otros puestos del mismo grupo. El contenido de cada
 * puesto vive en `lib/paginas-publicas.ts`.
 */
export default async function PuestoPage({ params }: Props) {
  const puesto = puestoPorSlug((await params).puesto);
  if (!puesto) notFound();
  const nombre = puesto.nombre.toLowerCase();
  return (
    <PaginaPublica
      pagina={puesto.pagina}
      migasExtra={[{ nombre: PUESTOS_LISTA.nombre, ruta: PUESTOS_LISTA.ruta }]}
      datosExtra={[servicioDePuesto(puesto)]}
    >
      <Seccion titulo={`Tareas de ${nombre}`}>
        <ul className="list-disc space-y-2 pl-5 marker:text-ink-soft">
          {puesto.tareas.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </Seccion>
      <Seccion titulo="Qué suelen pedir los locales">
        <ul className="list-disc space-y-2 pl-5 marker:text-ink-soft">
          {puesto.piden.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </Seccion>
      <Seccion titulo={`Cómo es trabajar ${comoTrabajas(puesto)} por turno`}>
        <p>{puesto.turno}</p>
        <p>
          En Oído elegís a qué turnos postularte; el local revisa tu perfil, te elige y vos confirmás. Las condiciones y
          el pago los acordás directamente con el local, y el registro es gratis.{" "}
          <Link href={PARA_TRABAJAR.ruta} className={ENLACE}>
            Cómo es trabajar con Oído
          </Link>
          .
        </p>
      </Seccion>
      <Seccion titulo={`Si tu local necesita ${puesto.pedir}`}>
        <Puntos
          numerada
          items={[
            ["Publicá el turno.", "Indicá la fecha, el horario y las condiciones."],
            [
              "Recibí postulaciones.",
              "Los trabajadores que tienen experiencia en el puesto y se encuentran en la zona pueden postularse.",
            ],
            ["Elegí a quién sumar.", "Revisá los perfiles y elegí a la persona adecuada para el servicio."],
          ]}
        />
        <p>
          Oído no cobra comisión por turno.{" "}
          <Link href={PARA_COMERCIOS.ruta} className={ENLACE}>
            Cómo conseguir personal para tu local
          </Link>
          .
        </p>
      </Seccion>
      <Seccion titulo={`Otros puestos de ${puesto.grupo === "Otros servicios" ? "otros servicios" : puesto.grupo.toLowerCase()}`}>
        <ul className="flex flex-wrap gap-2" data-otros-puestos>
          {puestosDelGrupo(puesto).map((o) => (
            <li key={o.slug}>
              <Link
                href={o.pagina.ruta}
                className="inline-flex min-h-[44px] items-center rounded-full bg-card px-4 text-sm font-semibold text-ink ring-1 ring-line"
              >
                {o.nombre} por turno
              </Link>
            </li>
          ))}
        </ul>
      </Seccion>
    </PaginaPublica>
  );
}
