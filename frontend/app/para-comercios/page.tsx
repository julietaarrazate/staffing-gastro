import Link from "next/link";
import PaginaPublica, { Puntos, Seccion } from "@/components/publicas/PaginaPublica";
import { PARA_COMERCIOS, PUESTOS_PUBLICOS, metadataDe } from "@/lib/paginas-publicas";

export const metadata = metadataDe(PARA_COMERCIOS);

export default function ParaComerciosPage() {
  return (
    <PaginaPublica pagina={PARA_COMERCIOS}>
      <Seccion>
        <p>
          ¿Se te bajó alguien a último momento o tenés un evento? En Oído publicás el turno y les llega a quienes
          trabajan en ese puesto cerca de tu local.
        </p>
        <Puntos
          items={[
            [
              "Para hoy o para la semana que viene.",
              "Un turno urgente avisa enseguida. Uno programado queda abierto hasta que lo cubrís.",
            ],
            ["Vos elegís.", "Ves el perfil, las reseñas, la puntualidad y si la persona está verificada."],
            ["Si no viene, elegís a otra", "de las que se postularon, sin publicar de nuevo."],
            ["Tus favoritos primero.", "A las personas que marcaste como favoritas les llega el aviso antes."],
            ["Sin comisión por turno.", "Le pagás directo a quien trabaja, como acuerden."],
          ]}
        />
      </Seccion>
      <Seccion titulo="Puestos que podés pedir">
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
