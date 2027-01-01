// Las piezas de color de «Personas» (dibujo 13, 2026-12-29): la barra de qué
// trabaja la gente, el cuadradito de cada fila y la pastilla de estado.

import type { ComponentType, ReactNode } from "react";
import { BuildingIcon, ShieldIcon, StoreIcon, UsersIcon } from "@/components/icons";
import { cn } from "@/lib/cn";
import { SECTOR_LABELS, sectorDelPuesto, trabajanPorSector } from "@/lib/sector-del-puesto";
import { SKILL_ACCENT } from "@/lib/skill-style";
import type { AdminUser, PlatformStats, WorkerSkill } from "@/lib/types";
import estilos from "./personas.module.css";

/** De qué trabaja la gente, por sector. No suma «Trabajan»: ese número cuenta
 * también las cuentas suspendidas y eliminadas. Sin el dato, nada. */
export function BarraPorSector({ stats, className }: { stats: PlatformStats | null; className?: string }) {
  if (!stats?.workers_by_skill) return null;
  const n = trabajanPorSector(stats.workers_by_skill, stats.workers_without_skill ?? 0);
  const tramos = [
    ...(["salon", "cocina", "barra"] as const).map((s) => ({ sector: s as string, cuantos: n[s], nombre: SECTOR_LABELS[s] })),
    { sector: "gris", cuantos: n.gris, nombre: n.desconocidos ? "otros o sin oficio" : "sin oficio" },
  ].filter((t) => t.cuantos > 0);
  if (tramos.length === 0) return null;
  return (
    <div className={className}>
      <div className={estilos.barra} aria-hidden="true">
        {tramos.map((t) => (
          <span key={t.sector} data-sector={t.sector} style={{ flex: t.cuantos }} />
        ))}
      </div>
      <ul className={estilos.leyenda} aria-label="De qué trabajan">
        {tramos.map((t) => (
          <li key={t.sector} data-sector={t.sector}>
            <b>{t.cuantos}</b> {t.nombre}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Cuadro({ sector, Icono }: { sector: string; Icono: ComponentType<{ size?: number }> }) {
  return (
    <span className={estilos.cuadro} data-sector={sector} aria-hidden="true">
      <Icono size={22} />
    </span>
  );
}

/** El cuadradito de un oficio, en el color de su sector (también en «Turnos en
 * vivo»). Sin oficio, o con uno que la web no conoce, gris. */
export function CuadroDeOficio({ oficio }: { oficio: string | null | undefined }) {
  const sector = sectorDelPuesto(oficio);
  return <Cuadro sector={sector ?? "gris"} Icono={sector ? SKILL_ACCENT[oficio as WorkerSkill].Icon : UsersIcon} />;
}

/** El cuadradito de una cuenta: el del oficio; el comercio, negro. */
export function CuadroDePersona({ user }: { user: AdminUser }) {
  if (user.role === "employer") return <Cuadro sector="comercio" Icono={StoreIcon} />;
  if (user.role === "admin") return <Cuadro sector="gris" Icono={ShieldIcon} />;
  return <CuadroDeOficio oficio={user.main_skill} />;
}

export function IconoDeRol({ role }: { role: string }) {
  const Icono = role === "employer" ? BuildingIcon : role === "admin" ? ShieldIcon : UsersIcon;
  return <Icono size={14} aria-hidden="true" />;
}

export type Tono = "verde" | "ambar" | "rojo" | "gris";

export function Pastilla({ tono, children }: { tono: Tono; children: ReactNode }) {
  return (
    <span className={estilos.pastilla} data-tono={tono}>
      {children}
    </span>
  );
}

/** El punto de color de un filtro. */
export function Punto({ tono }: { tono: Tono }) {
  return <span className={estilos.punto} data-tono={tono} aria-hidden="true" />;
}

/** «Hoy», en verde y con su punto. */
export function Hoy() {
  return (
    <span className={estilos.hoy} data-tono="verde">
      <span className={estilos.punto} aria-hidden="true" />
      Hoy
    </span>
  );
}

export function RotuloDeGrupo({ id, children, cuantos, className }: { id: string; children: ReactNode; cuantos: string; className?: string }) {
  return (
    <h2 id={id} className={cn(estilos.rotulo, className)}>
      {children} <b>{cuantos}</b>
    </h2>
  );
}

/** La tarjeta negra de la compu: las tres cifras en fila. */
export function CifrasDePersonas({ stats }: { stats: PlatformStats | null }) {
  const publicaron = stats?.companies_published_7d;
  const mirar = stats?.needs_attention_count;
  return (
    <div className={estilos.cifrasCompu}>
      <div>
        <p className={estilos.cifraCompu}>
          <b>{stats?.workers ?? "—"}</b> <span>Trabajan</span>
        </p>
        <BarraPorSector stats={stats} />
      </div>
      <div>
        <p className={estilos.cifraCompu}>
          <b>{stats?.employers ?? "—"}</b> <span>{stats?.employers === 1 ? "Comercio" : "Comercios"}</span>
        </p>
        {publicaron !== undefined && (
          <p className={estilos.bajadaCompu}>
            {publicaron === 0
              ? "Ninguno publicó un turno en los últimos 7 días"
              : publicaron === 1
                ? "1 publicó un turno en los últimos 7 días"
                : `${publicaron} publicaron un turno en los últimos 7 días`}
          </p>
        )}
      </div>
      {mirar !== undefined && (
        <div>
          <p className={cn(estilos.cifraCompu, mirar > 0 && estilos.paraMirar)}>
            <b>{mirar}</b> <span>Para mirar</span>
          </p>
          <p className={estilos.bajadaCompu}>
            {mirar === 0 ? "Ninguna cuenta activa debe confirmar el mail" : mirar === 1 ? "No confirmó el mail" : "No confirmaron el mail"}
          </p>
        </div>
      )}
    </div>
  );
}

export const CON_AIRE = estilos.conAire;
