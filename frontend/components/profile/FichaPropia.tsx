/**
 * La ficha de «Editar perfil» de quien trabaja: cómo la ve el comercio (el
 * bloque negro) y cada parte como un renglón que se toca. Sólo dibuja: qué se guarda y cuándo es de `WorkerProfileForm`.
 */
import type { ReactNode } from "react";
import ImageUpload from "@/components/ImageUpload";
import BloqueNegro, { Cifra, Cifras } from "@/components/ui/BloqueNegro";
import { CuadroOficio, CuadroPapel } from "@/components/ui/Cuadro";
import Renglon, { CuadroMas } from "@/components/ui/Renglon";
import { cn } from "@/lib/cn";
import {
  CheckIcon,
  ChevronRightIcon,
  FileTextIcon,
  GlobeIcon,
  MapPinIcon,
  MessageIcon,
  StarIcon,
  UtensilsIcon,
} from "@/components/icons";
import { formatRating, hasRating, NEW_LABEL } from "@/lib/reputation";
import { renglonDe, TITULO_PARTE, type Parte } from "@/lib/perfil-partes";
import { SKILL_LABELS, type WorkerProfile } from "@/lib/types";
import estilos from "./perfil.module.css";

function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  const primera = partes[0]?.charAt(0) ?? "";
  const ultima = partes.length > 1 ? partes[partes.length - 1].charAt(0) : "";
  return (primera + ultima).toUpperCase();
}

/**
 * Sólo lo que el comercio ve en la ficha pública (`FichaTrabajadorContenido` y
 * `/workers/[id]`): foto, nombre, zona, identidad, reputación, turnos y años.
 */
export function BloquePerfil({
  perfil,
  nombre,
  onFoto,
}: {
  perfil: WorkerProfile | null;
  nombre: string;
  /** Sin perfil todavía no hay dónde guardar la foto. */
  onFoto: (url: string) => void;
}) {
  const sinFoto = <span className={estilos.iniciales}>{iniciales(nombre)}</span>;
  const nota = perfil && hasRating(perfil.rating) ? perfil.rating : null;
  const turnos = perfil?.events_completed ?? 0;
  const anios = perfil?.years_experience ?? 0;
  const conHistoria = nota !== null || turnos > 0;
  return (
    <BloqueNegro data-testid="bloque-perfil">
      <div className={estilos.persona}>
        <div className={estilos.foto}>
          {perfil ? (
            <ImageUpload
              avatar
              camaraSiempre
              size={66}
              value={perfil.photo_url}
              onChange={onFoto}
              fallbackLabel={nombre}
              sinFoto={sinFoto}
            />
          ) : (
            <div aria-hidden className="h-[66px] w-[66px]">
              {sinFoto}
            </div>
          )}
        </div>
        <div className={estilos.quien}>
          <p className={estilos.nombre}>{nombre}</p>
          {perfil?.city && (
            <p className={estilos.lugar}>
              <MapPinIcon size={13} aria-hidden className="shrink-0" />
              {perfil.city}
            </p>
          )}
          {perfil?.identidad_verificada && (
            <span className={estilos.verificada}>
              <CheckIcon size={13} strokeWidth={3.4} aria-hidden />
              Identidad verificada
            </span>
          )}
        </div>
      </div>
      {!conHistoria && (
        <>
          <p className={estilos.nuevo}>{NEW_LABEL}</p>
          <p className={estilos.nuevoDetalle}>Tu reputación arranca con tu primer turno.</p>
        </>
      )}
      {(conHistoria || anios > 0) && (
        <Cifras>
          {nota !== null && (
            <Cifra
              rotulo="Reputación"
              valor={
                <>
                  <StarIcon size={24} filled aria-hidden className={estilos.estrella} />
                  {formatRating(nota)}
                </>
              }
            />
          )}
          {turnos > 0 && <Cifra rotulo={turnos === 1 ? "Turno" : "Turnos"} valor={turnos} />}
          {anios > 0 && <Cifra rotulo={anios === 1 ? "Año" : "Años"} valor={anios} />}
        </Cifras>
      )}
    </BloqueNegro>
  );
}

const INVITACION: Record<Parte, string> = {
  zona: "Elegí tu zona",
  oficio: "Elegí tu oficio",
  sobre: "Contá tu experiencia",
  idiomas: "Sumá idiomas y cursos",
  cv: "Subí tu CV",
};

const ICONO: Record<Parte, typeof MapPinIcon> = {
  zona: MapPinIcon,
  oficio: UtensilsIcon,
  sobre: MessageIcon,
  idiomas: GlobeIcon,
  cv: FileTextIcon,
};

/** Las partes cuyo renglón muestra texto propio de la persona: no se graban ni
 *  se miden (ADR-0044, `lib/analitica.ts`). */
const PRIVADAS: readonly Parte[] = ["sobre", "idiomas", "cv"];

/** Qué dice cada renglón: arriba lo cargado y abajo cómo se llama la parte. */
function dichoDe(parte: Parte, perfil: WorkerProfile | null): { valor: string; segundo?: string } {
  const { texto } = renglonDe(parte, perfil);
  if (parte === "oficio" && perfil) {
    const puestos = perfil.skills.filter((s) => SKILL_LABELS[s]).map((s) => SKILL_LABELS[s]);
    return { valor: puestos.join(", ") };
  }
  if (parte === "sobre") return { valor: `«${texto}»` };
  if (parte === "idiomas" && perfil) {
    const idiomas = perfil.languages.join(", ");
    const cursos = perfil.certifications.join(", ");
    return idiomas ? { valor: idiomas, segundo: cursos } : { valor: cursos };
  }
  return { valor: texto ?? "" };
}

/**
 * Una parte de la ficha, como un renglón de «Próximos»: se toca y se abre su
 * hoja. Lo que falta lleva el «+» y la invitación.
 */
export function RenglonParte({
  parte,
  perfil,
  onAbrir,
  children,
}: {
  parte: Parte;
  perfil: WorkerProfile | null;
  onAbrir: () => void;
  /** Cómo viene su guardado: en camino, falló o quedó algo sin guardar. */
  children?: ReactNode;
}) {
  const { falta } = renglonDe(parte, perfil);
  const Icono = ICONO[parte];
  const titulo = TITULO_PARTE[parte];
  const privado = PRIVADAS.includes(parte) ? "ph-no-capture" : undefined;
  const primero = parte === "oficio" ? perfil?.skills.find((s) => SKILL_LABELS[s]) : undefined;
  const { valor, segundo } = falta ? { valor: "", segundo: undefined } : dichoDe(parte, perfil);
  return (
    <Renglon
      aria-haspopup="dialog"
      onTocar={onAbrir}
      icono={
        falta ? (
          <CuadroMas />
        ) : primero ? (
          <CuadroOficio position={primero} />
        ) : (
          <CuadroPapel>
            <Icono size={19} />
          </CuadroPapel>
        )
      }
      titulo={titulo}
      detalle={
        falta ? (
          INVITACION[parte]
        ) : (
          <>
            <span className={cn(parte === "sobre" && estilos.cortado, privado)}>{valor}</span>
            {segundo && <span className={cn("block", privado)}> {segundo}</span>}
          </>
        )
      }
      derecha={
        falta ? (
          <span aria-hidden="true" data-testid="falta" className={estilos.punto} />
        ) : (
          <ChevronRightIcon size={18} aria-hidden="true" className="text-ink-soft" />
        )
      }
    >
      {children}
    </Renglon>
  );
}
