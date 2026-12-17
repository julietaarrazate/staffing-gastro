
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

export const PREGUNTA_INSTALAR = "¿Cómo instalo Oído en mi celular?";

/** «¿Oído ya está disponible?»: la primera de la portada y también de «Cómo funciona» y
 *  «Para locales» (`lib/paginas-publicas.ts`). Escrita una sola vez: cuando
 *  haya fecha de arranque, cambia en los tres lugares. */
export const PREGUNTA_YA_FUNCIONA: { pregunta: string; respuesta: string } = {
  pregunta: "¿Oído ya está disponible?",
  respuesta: "Podés registrarte y completar tu perfil. Te notificaremos cuando comience la operación.",
};

export const PREGUNTAS: { pregunta: string; respuesta: string }[] = [
  // Las dos primeras dicen cómo arranca Oído (crítica de la landing, F3 y
  // F19). Desde el 2026-12-13, en positivo y sin un barrio primero (Julieta:
  // «nunca hay que poner que no»; «si solo pongo Palermo, gente de otros
  // barrios no se anota»). Sin fecha: cuando haya una, va en la primera.
  PREGUNTA_YA_FUNCIONA,
  {
    pregunta: "¿En qué barrios funciona Oído?",
    respuesta:
      "La apertura se realiza progresivamente en la Ciudad de Buenos Aires, según la incorporación de trabajadores y establecimientos en cada zona.",
  },
  {
    pregunta: "¿Cómo se realiza el pago de los turnos?",
    respuesta:
      "El establecimiento paga directamente al trabajador, según las condiciones acordadas entre ambas partes. Oído no cobra comisión por turno.",
  },
  {
    pregunta: "¿Qué sucede si un trabajador no se presenta?",
    respuesta:
      "El establecimiento puede registrar la ausencia y seleccionar a otra persona entre quienes se hayan postulado, sin necesidad de publicar nuevamente el turno.",
  },
  {
    pregunta: "¿Cómo funcionan las verificaciones?",
    respuesta:
      "Los perfiles pueden incluir verificaciones de identidad para trabajadores y de información comercial para establecimientos. El estado de verificación se muestra en el perfil.",
  },
  {
    pregunta: "¿Oído tiene costo para quienes trabajan?",
    respuesta: "No. El registro y el uso de la plataforma para trabajadores son gratuitos.",
  },
  {
    // En pantalla esta respuesta la reemplazan los pasos de `InstalarPasos`;
    // este texto es el que leen los buscadores (`FAQPage`).
    pregunta: PREGUNTA_INSTALAR,
    respuesta:
      "Oído se puede instalar directamente desde el navegador, sin pasar por una tienda de aplicaciones. En Android, abrí Oído en el navegador y seleccioná «Instalar aplicación» o «Agregar a pantalla de inicio». En iPhone, abrí Oído en Safari, tocá «Compartir» y seleccioná «Agregar a pantalla de inicio». Una vez instalada, podés acceder desde el ícono de tu celular.",
  },
];
