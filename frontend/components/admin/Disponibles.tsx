// Quién tiene «Disponible ahora» prendido, en «Turnos en vivo» (pedido de
// Abril, 2026-12-29). Se dice sólo nombre, oficios, zona, hasta cuándo, si
// tiene la identidad verificada y, frente a un turno, a qué distancia
// aproximada está. Nada de coordenadas ni mapa de personas (ADR-0014 §3).

import Link from "next/link";
import { ChevronRightIcon, UsersIcon } from "@/components/icons";
import { EmptyState, Sheet } from "@/components/ui";
import { TARJETA_PAPEL } from "@/components/admin/BloqueAdmin";
import { CuadroDeOficio } from "@/components/admin/PiezasPersonas";
import { TOPE_CERCA, TOPE_DISPONIBLES, conTope, formatDistancia, oficiosEnUnRenglon } from "@/components/admin/live";
import { cn } from "@/lib/cn";
import { formatShiftTime, formatShiftWhen } from "@/lib/datetime";
import { plural } from "@/lib/format";
import { SKILL_LABELS } from "@/lib/types";
import type { AvailablePerson, LiveShift, NearbyAvailable } from "@/lib/types";
import estilos from "./disponibles.module.css";

export type Vista = "turnos" | "personas";

export function SelectorDeVista({
  vista,
  onElegir,
  turnos,
  disponibles,
}: {
  vista: Vista;
  onElegir: (v: Vista) => void;
  turnos: number | undefined;
  disponibles: number;
}) {
  const opciones = [
    { valor: "turnos" as const, texto: `Turnos sin cubrir${turnos === undefined ? "" : ` · ${turnos}`}` },
    { valor: "personas" as const, texto: `Personas disponibles · ${conTope(disponibles, TOPE_DISPONIBLES)}` },
  ];
  return (
    <div role="group" aria-label="Qué ver" className={estilos.vistas}>
      {opciones.map((o) => (
        <button key={o.valor} type="button" aria-pressed={vista === o.valor} onClick={() => onElegir(o.valor)} className={estilos.vista}>
          {o.texto}
        </button>
      ))}
    </div>
  );
}

type Cercana = { persona: AvailablePerson; cerca: NearbyAvailable };

/** Las de `nearby_available` que están en `available_now`, en su orden (la más
 * cercana primero). `null`: ese turno no tiene punto, no se dice nada. */
export function cercanas(shift: LiveShift, disponibles: AvailablePerson[] | undefined): Cercana[] | null {
  if (!shift.nearby_available || !disponibles) return null;
  const porId = new Map(disponibles.map((p) => [p.user_id, p]));
  return shift.nearby_available.flatMap((cerca) => {
    const persona = porId.get(cerca.user_id);
    return persona ? [{ persona, cerca }] : [];
  });
}

/** En la tarjeta del turno: cuántas hay cerca (se toca) o que no hay nadie. */
export function CercaDelTurno({ lista, onVer }: { lista: Cercana[]; onVer: () => void }) {
  if (lista.length === 0) return <p className="text-caption font-semibold text-ink-soft">Nadie cerca ahora</p>;
  const n = lista.length;
  return (
    <button type="button" onClick={onVer} className={estilos.cerca}>
      <UsersIcon size={16} aria-hidden="true" />
      {conTope(n, TOPE_CERCA)} {n === 1 ? "disponible cerca" : "disponibles cerca"}
    </button>
  );
}

function Datos({ persona, sinVerificar = false }: { persona: AvailablePerson; sinVerificar?: boolean }) {
  const linea = [oficiosEnUnRenglon(persona.skills, SKILL_LABELS), persona.zone, sinVerificar && !persona.identity_verified && "sin verificar"]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className={estilos.datos}>
      <p className="font-bold leading-snug text-ink">{persona.full_name}</p>
      {linea && <p className="text-caption text-ink-soft">{linea}</p>}
      <p className={estilos.hasta}>Hasta las {formatShiftTime(persona.available_until)}</p>
      {persona.identity_verified && <span className="sr-only">Identidad verificada</span>}
    </div>
  );
}

export function ListaDisponibles({ personas, compu }: { personas: AvailablePerson[]; compu: boolean }) {
  if (personas.length === 0) {
    return (
      <EmptyState
        icon={<UsersIcon size={26} />}
        title="Nadie disponible ahora"
        queHacer="Cuando alguien prenda «Disponible ahora», aparece acá sin recargar."
      />
    );
  }
  const tope = personas.length >= TOPE_DISPONIBLES;
  const verificadas = personas.filter((p) => p.identity_verified).length;
  return (
    <>
      <p className="mb-3 px-1 text-caption font-semibold text-ink-soft">
        {tope
          ? `${TOPE_DISPONIBLES}+ personas disponibles ahora`
          : `${plural(personas.length, "persona disponible", "personas disponibles")} ahora · ${verificadas} con identidad verificada`}
      </p>
      <ul className={compu ? "admin-lista-3" : "grid grid-cols-1 gap-2"} aria-label="Personas disponibles">
        {personas.map((p) => (
          <li key={p.user_id} className="min-w-0">
            <Link href={`/admin/personas/${p.user_id}`} className={cn(TARJETA_PAPEL, estilos.persona)}>
              <CuadroDeOficio oficio={p.skills[0]} />
              <Datos persona={p} sinVerificar />
              <ChevronRightIcon size={18} className="shrink-0 text-ink-soft" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

/** La hoja que sube con quiénes están cerca de un turno. */
export function HojaCercanas({
  turno,
  lista,
  onClose,
}: {
  turno: LiveShift | null;
  lista: Cercana[];
  onClose: () => void;
}) {
  return (
    <Sheet open={turno !== null} onClose={onClose} title="Disponibles cerca">
      {turno && (
        <div className="mx-auto max-w-[34rem]">
          <p className="mb-3 break-words text-center text-caption text-ink-soft">
            {[turno.title || SKILL_LABELS[turno.position], turno.company_name, formatShiftWhen(turno.start_at, turno.end_at)]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {lista.length === 0 ? (
            <p className="py-4 text-center text-sm font-semibold text-ink-soft">Nadie cerca ahora</p>
          ) : (
            <>
              <ul className="grid gap-2">
                {lista.map(({ persona, cerca }) => (
                  <li key={persona.user_id} className="min-w-0">
                    <Link href={`/admin/personas/${persona.user_id}`} className={cn(TARJETA_PAPEL, estilos.persona)}>
                      <CuadroDeOficio oficio={persona.skills[0]} />
                      <Datos persona={persona} sinVerificar />
                      <p className={estilos.lejos}>
                        {formatDistancia(cerca.distance_km)}
                        {!cerca.same_position && <small>otro puesto</small>}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-ink-soft">
                La distancia es aproximada. Con esto podés escribirle al comercio o abrir la ficha de la persona.
              </p>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}
