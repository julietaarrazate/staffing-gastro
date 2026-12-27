"use client";

import { useState } from "react";
import { CountUp } from "@/components/ui";
import { formatMinutesOpen } from "@/components/admin/live";
import estilos from "./minutos.module.css";

/** Un día: de ahí en más se lee en días y horas, y contar desde cero no dice nada. */
const UN_DIA = 24 * 60;

/**
 * Los minutos que lleva un turno sin cubrir. El que más apura (`cuenta`) sube
 * desde cero al entrar; en todos, cada vez que el tablero se renueva y pasó un
 * minuto, la cifra nueva entra desde abajo. Una sola cifra cuenta por pantalla
 * (`docs/design-system/motion.md`).
 */
export default function MinutosSinCubrir({ minutos, cuenta = false }: { minutos: number; cuenta?: boolean }) {
  // Lo que se decide al aparecer vale para siempre: una tarjeta que después
  // queda primera no vuelve a contar.
  const [alEntrar] = useState({ minutos, cuenta: cuenta && minutos < UN_DIA });
  if (minutos === alEntrar.minutos) {
    return alEntrar.cuenta ? <CountUp value={minutos} format={formatMinutesOpen} /> : <span>{formatMinutesOpen(minutos)}</span>;
  }
  return (
    <span key={minutos} className={estilos.entra}>
      {formatMinutesOpen(minutos)}
    </span>
  );
}
