import PaginaPublica, { Seccion } from "@/components/publicas/PaginaPublica";
import { PRECIOS, metadataDe } from "@/lib/paginas-publicas";

export const metadata = metadataDe(PRECIOS);

// Sin montos hasta que se anuncien los planes, igual que la carta de la portada.
export default function PreciosPage() {
  return (
    <PaginaPublica pagina={PRECIOS}>
      <Seccion>
        <p>
          Lo que ya está definido: Oído no cobra comisión por turno, y a quien trabaja le pagás directo, como
          acuerden.
        </p>
        <ul className="list-disc space-y-2 pl-5 marker:text-ink-soft">
          <li>
            <strong className="font-semibold text-ink">Para trabajar, Oído es gratis.</strong>
          </li>
          <li>
            <strong className="font-semibold text-ink">Para locales:</strong> creá la cuenta de tu local y te
            avisamos cuando abran los planes.
          </li>
        </ul>
      </Seccion>
    </PaginaPublica>
  );
}
