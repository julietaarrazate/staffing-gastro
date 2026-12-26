import type { MotivoDeProblema, QuienAviso, ResultadoDeProblema, Shift } from "@/lib/types";

/**
 * «Hubo un problema» (ADR-0057): cualquiera de las dos partes avisa que un
 * turno empezado salió mal. Mientras el aviso está abierto el turno queda en
 * pausa y lo resuelve Oído. Las reglas son del servidor
 * (`shift/domain/problema.py`); acá van los motivos que se ofrecen a cada parte
 * y lo que se le dice a cada una.
 */

/** Tope del texto libre. Espeja `MAX_DETALLE`. */
export const MAX_DETALLE = 600;

/** Los motivos de cada parte, en el orden en que se ofrecen. Espeja `MOTIVOS_POR_PARTE`. */
export const MOTIVOS: Record<QuienAviso, readonly { valor: MotivoDeProblema; texto: string }[]> = {
  persona: [
    { valor: "me_mandaron_antes", texto: "Me mandaron a casa antes de terminar" },
    { valor: "no_era_lo_acordado", texto: "No era lo acordado (tarea, horario o pago)" },
    { valor: "maltrato", texto: "Hubo maltrato" },
    { valor: "otro", texto: "Otro motivo" },
  ],
  comercio: [
    { valor: "se_fue_antes", texto: "Se fue antes de terminar" },
    { valor: "no_hizo_el_trabajo", texto: "No hizo el trabajo" },
    { valor: "maltrato", texto: "Hubo maltrato" },
    { valor: "otro", texto: "Otro motivo" },
  ],
};

type ConProblema = Pick<
  Shift,
  "problem_open" | "problem_reported_by" | "problem_resolution" | "problem_resolved_at" | "can_report_problem"
>;

/** ¿El turno está en pausa por un aviso sin resolver? */
export function enPausa(shift: Pick<Shift, "problem_open">): boolean {
  return shift.problem_open === true;
}

/** ¿Hay algo de «hubo un problema» para mostrar en este turno? */
export function tieneProblema(shift: ConProblema): boolean {
  return shift.can_report_problem === true || enPausa(shift) || shift.problem_resolution != null;
}

/** Lo que lee cada parte mientras el aviso está abierto. */
export function textoDeLaPausa(
  shift: Pick<Shift, "problem_reported_by">,
  soy: QuienAviso,
  nombreDelOtro: string | null = null,
): { titulo: string; detalle: string } {
  if (shift.problem_reported_by === soy) {
    return {
      titulo: "Avisaste que hubo un problema",
      detalle:
        "El turno queda en pausa: no se cierra ni cambia la reputación de nadie hasta que Oído lo revise. Te avisamos cuando se resuelva.",
    };
  }
  const quien = soy === "persona" ? (nombreDelOtro ?? "El comercio") : (nombreDelOtro ?? "La persona");
  return {
    titulo: `${quien} avisó que hubo un problema`,
    detalle:
      "El turno queda en pausa: no se cierra ni cambia la reputación de nadie hasta que Oído lo revise. Si querés contar tu versión, escribinos desde Soporte.",
  };
}

/** Lo mismo en una sola línea, para las filas que sólo tienen una (el panel en la compu). */
export function lineaDeLaPausa(
  shift: Pick<Shift, "problem_reported_by">,
  soy: QuienAviso,
  nombreDelOtro: string | null = null,
): string {
  if (shift.problem_reported_by === soy) {
    return "En pausa: avisaste que hubo un problema y Oído lo está revisando.";
  }
  const quien = soy === "persona" ? (nombreDelOtro ?? "el comercio") : (nombreDelOtro ?? "la persona");
  return `En pausa: ${quien} avisó que hubo un problema y Oído lo está revisando.`;
}

/** Cómo quedó, para cada parte. `null` si no hubo aviso o sigue abierto. */
export function textoDeLaResolucion(
  resultado: ResultadoDeProblema | null | undefined,
  soy: QuienAviso,
): string | null {
  switch (resultado) {
    case "trabajado":
      return "Oído revisó el aviso de problema: el turno quedó cerrado como trabajado.";
    case "parcial":
      return "Oído revisó el aviso de problema: el turno quedó cerrado sin cambios en la reputación de nadie.";
    case "persona_se_fue":
      return soy === "persona"
        ? "Oído revisó el aviso de problema: el turno quedó como no trabajado y cuenta como una ausencia."
        : "Oído revisó el aviso de problema: a la persona le cuenta como una ausencia.";
    case "comercio_no_dejo":
      return soy === "persona"
        ? "Oído revisó el aviso de problema: no cambia tu reputación."
        : "Oído revisó el aviso de problema: te cuenta como una cancelación tardía.";
    default:
      return null;
  }
}

/** Las cuatro salidas que elige la administración, con lo que hace cada una. */
export const RESULTADOS: readonly { valor: ResultadoDeProblema; texto: string; efecto: string }[] = [
  {
    valor: "trabajado",
    texto: "Se trabajó",
    efecto: "Se cierra como un turno común: suma a la persona y queda por pagar.",
  },
  {
    valor: "parcial",
    texto: "Se trabajó una parte",
    efecto: "Se cierra sin sumarle ni restarle nada a nadie. Lo trabajado se paga igual.",
  },
  {
    valor: "persona_se_fue",
    texto: "La persona se fue o no trabajó",
    efecto: "Se cierra y a la persona le cuenta como una ausencia.",
  },
  {
    valor: "comercio_no_dejo",
    texto: "El comercio no la dejó trabajar",
    efecto: "Se cierra y al comercio le cuenta como una cancelación tardía.",
  },
];
