/**
 * La ficha de «Editar perfil» de quien trabaja: cómo la ve el comercio (el
 * bloque negro), cada parte como una tarjeta que se toca y «Disponible». Sólo
 * dibuja: qué se guarda y cuándo es de `WorkerProfileForm`.
 */
import type { ReactNode } from "react";
import ImageUpload from "@/components/ImageUpload";
import BloqueNegro, { Cifra, Cifras } from "@/components/ui/BloqueNegro";
import { CuadroNegro, CuadroOficio } from "@/components/ui/Cuadro";
import {
  CheckIcon,
  FileTextIcon,
  GlobeIcon,
  MapPinIcon,
  MessageIcon,
  PencilIcon,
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
        <div className="min-w-0 flex-1">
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

/** Cuántos oficios se nombran antes del «+N». */
const OFICIOS_A_LA_VISTA = 2;

/** Las partes cuya tarjeta muestra texto propio de la persona: no se graban ni
 *  se miden (ADR-0044, `lib/analitica.ts`). */
const PRIVADAS: readonly Parte[] = ["sobre", "idiomas", "cv"];

/** El nombre accesible sale de lo escrito adentro: empieza con el de la parte
 *  y contiene todo lo que se ve. */
function Contenido({ parte, perfil }: { parte: Parte; perfil: WorkerProfile | null }) {
  const titulo = TITULO_PARTE[parte];
  const { texto, falta } = renglonDe(parte, perfil);
  const privado = PRIVADAS.includes(parte) ? " ph-no-capture" : "";
  if (falta) {
    return (
      <>
        <span className="sr-only">{titulo} </span>
        <span className={estilos.valor}>+ {INVITACION[parte]}</span>
      </>
    );
  }
  if (parte === "oficio" && perfil) {
    const puestos = perfil.skills.filter((s) => SKILL_LABELS[s]);
    const resto = puestos.slice(OFICIOS_A_LA_VISTA);
    return (
      <span className={estilos.puestos}>
        <span className="sr-only">{titulo} </span>
        {puestos.slice(0, OFICIOS_A_LA_VISTA).map((s) => (
          <span key={s} className={estilos.puesto}>
            <CuadroOficio position={s} />
            {SKILL_LABELS[s]}{" "}
          </span>
        ))}
        {resto.length > 0 && (
          <span>
            +{resto.length}
            <span className="sr-only">: {resto.map((s) => SKILL_LABELS[s]).join(", ")}</span>
          </span>
        )}
      </span>
    );
  }
  let valor: ReactNode = texto;
  let segundo: ReactNode = null;
  if (parte === "sobre") valor = `«${texto}»`;
  if (parte === "idiomas" && perfil) {
    const idiomas = perfil.languages.join(" · ");
    const cursos = perfil.certifications.join(", ");
    valor = idiomas || cursos;
    segundo = idiomas ? cursos : null;
  }
  return (
    <>
      <span className={estilos.dato}>{titulo}</span>{" "}
      <span className={`${estilos.valor}${parte === "sobre" ? ` ${estilos.cortado}` : ""}${privado}`}>{valor}</span>
      {segundo && (
        <>
          {" "}
          <span className={`${estilos.segundo}${privado}`}>{segundo}</span>
        </>
      )}
    </>
  );
}

export function TarjetaParte({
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
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={(e) => {
        // Safari no enfoca un botón al tocarlo: sin esto, al cerrar el foco no
        // vuelve a la tarjeta.
        e.currentTarget.focus();
        onAbrir();
      }}
      className={`${estilos.tarjeta}${falta ? ` ${estilos.hueco}` : ""}`}
    >
      {falta ? (
        <span aria-hidden className={estilos.cuadroHueco}>
          <Icono size={18} />
        </span>
      ) : (
        parte !== "oficio" && (
          <CuadroNegro>
            <Icono size={18} />
          </CuadroNegro>
        )
      )}
      <span className={estilos.cuerpo}>
        <Contenido parte={parte} perfil={perfil} />
        {children}
      </span>
      {falta ? (
        <span aria-hidden data-testid="falta" className={estilos.punto} />
      ) : (
        <PencilIcon size={15} aria-hidden className="shrink-0 text-ink-soft" />
      )}
    </button>
  );
}

export function TarjetaDisponible({
  activa,
  onCambiar,
  apagada,
}: {
  activa: boolean;
  onCambiar: (v: boolean) => void;
  apagada: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={activa}
      aria-label="Disponible para tomar turnos"
      disabled={apagada}
      onClick={() => onCambiar(!activa)}
      className={estilos.disponible}
    >
      <span className="min-w-0">
        <span className={estilos.estado}>{activa ? "Disponible" : "No disponible"}</span>
        <span className={estilos.segundo}>para tomar turnos</span>
      </span>
      <span aria-hidden className={estilos.llave} />
    </button>
  );
}
