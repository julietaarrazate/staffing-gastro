
/**
 * Preguntas frecuentes de la landing. Una sola lista para la sección y para
 * los datos estructurados (`FAQPage` en app/page.tsx), así lo que lee Google
 * es lo mismo que lee la persona.
 *
 * Desde el 2026-12-21 (pedido de Abril) son cinco, en la voz de la casa
 * (`docs/design-system/voz.md`): «el local» y «quien trabaja», sin «el
 * establecimiento» ni «se realiza». "¿Cuánto cuesta?" volvió ese día, porque
 * la landing ya no tiene sección de precios, y junta el costo con cómo se
 * paga el turno; los barrios van en la primera. Sin montos (Julieta,
 * 2026-12-12) y sin «gratis» para el local (ADR-0020): dice lo mismo que
 * «Mi plan», «Durante la beta no se cobra».
 *
 * Sólo van respuestas que el producto ya cumple (y, desde el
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
  respuesta:
    "Abrimos barrio por barrio en la Ciudad de Buenos Aires, a medida que se anotan locales y gente en cada zona. Creá tu cuenta y te vamos a avisar cuando arranque la tuya.",
};

export const PREGUNTAS: { pregunta: string; respuesta: string }[] = [
  // La primera dice cómo arranca Oído (crítica de la landing, F3 y F19).
  // Desde el 2026-12-13, en positivo y sin un barrio primero (Julieta:
  // «nunca hay que poner que no»; «si solo pongo Palermo, gente de otros
  // barrios no se anota»). Sin fecha: cuando haya una, va acá.
  PREGUNTA_YA_FUNCIONA,
  {
    pregunta: "¿Cuánto cuesta?",
    respuesta:
      "Para quien trabaja, es gratis. Al local no le cobramos comisión por turno: el turno se lo paga directo a quien trabajó, lo que acordaron entre los dos. Durante la beta no se cobra; después va a haber planes mensuales.",
  },
  {
    pregunta: "¿Qué pasa si la persona no viene?",
    respuesta: "El local marca la ausencia y elige a otra persona entre quienes se postularon, sin publicar el turno de nuevo.",
  },
  {
    pregunta: "¿Cómo se verifican los perfiles?",
    // Obligatorio para que un local le asigne un turno (`/terminos`, «Verificación»; `VERIFICACION_OBLIGATORIA`).
    respuesta:
      "Antes de su primer turno, cada persona verifica su identidad con su DNI y una selfie, y alguien de nuestro equipo la revisa. El local puede verificar sus datos comerciales.",
  },
  {
    // En pantalla esta respuesta la reemplazan los pasos de `InstalarPasos`;
    // este texto es el que leen los buscadores (`FAQPage`).
    pregunta: PREGUNTA_INSTALAR,
    respuesta:
      "Oído se puede instalar directamente desde el navegador, sin pasar por una tienda de aplicaciones. En Android, abrí Oído en el navegador y seleccioná «Instalar aplicación» o «Agregar a pantalla de inicio». En iPhone, abrí Oído en Safari, tocá «Compartir» y seleccioná «Agregar a pantalla de inicio». Una vez instalada, podés acceder desde el ícono de tu celular.",
  },
];
