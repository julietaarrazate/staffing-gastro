
/**
 * Preguntas frecuentes de la landing. Una sola lista para la sección y para
 * los datos estructurados (`FAQPage` en app/page.tsx), así lo que lee Google
 * es lo mismo que lee la persona.
 *
 * "¿Cuánto cuesta?" salió el 2026-10-18: lo responde la sección de precios,
 * más arriba. Sólo van respuestas que el producto ya cumple (y, desde el
 * 2026-12-12, las que dicen con franqueza lo que todavía no). Quedan afuera hasta tenerlas
 * validadas: quién es el empleador y si hace falta monotributo (asesoría
 * legal) y el medio de pago recomendado (auditoría de la landing,
 * 2026-10-12).
 */

export const PREGUNTA_INSTALAR = "¿Cómo la bajo al celular?";

/** «¿Ya funciona?»: la primera de la portada y también de «Cómo funciona» y
 *  «Para locales» (`lib/paginas-publicas.ts`). Escrita una sola vez: cuando
 *  haya fecha de arranque, cambia en los tres lugares. */
export const PREGUNTA_YA_FUNCIONA: { pregunta: string; respuesta: string } = {
  pregunta: "¿Ya funciona?",
  respuesta: "Ya podés crear tu cuenta y dejar tu perfil listo. Te avisamos el día del arranque.",
};

export const PREGUNTAS: { pregunta: string; respuesta: string }[] = [
  // Las dos primeras dicen cómo arranca Oído (crítica de la landing, F3 y
  // F19). Desde el 2026-12-13, en positivo y sin un barrio primero (Julieta:
  // «nunca hay que poner que no»; «si solo pongo Palermo, gente de otros
  // barrios no se anota»). Sin fecha: cuando haya una, va en la primera.
  PREGUNTA_YA_FUNCIONA,
  {
    pregunta: "¿En qué barrios va a estar?",
    respuesta:
      "En toda la Ciudad de Buenos Aires. Abrimos barrio por barrio, cuando se anota suficiente gente para cubrir los turnos: cuanto antes se sume tu barrio, antes abre.",
  },
  {
    pregunta: "¿Cómo le pago a quien trabaja?",
    respuesta: "Le pagás vos directo, como acuerden, sin comisión y sin intermediarios.",
  },
  {
    pregunta: "¿Qué pasa si no viene?",
    respuesta: "Lo marcás como ausente y elegís a otra persona de las que se postularon, sin volver a publicar.",
  },
  {
    pregunta: "¿Cómo verifican a las personas?",
    respuesta:
      "Verificamos la identidad de cada trabajador y los datos fiscales de cada comercio.",
  },
  {
    pregunta: "Si trabajo, ¿me cobran algo?",
    respuesta: "Para trabajar es gratis, y el local te paga directo.",
  },
  {
    pregunta: PREGUNTA_INSTALAR,
    respuesta:
      "Desde esta misma página, gratis y sin pasar por ninguna tienda. En Android tocá Instalar; en iPhone, Compartir y después Agregar a inicio. Queda como cualquier app y te llegan los avisos.",
  },
];
