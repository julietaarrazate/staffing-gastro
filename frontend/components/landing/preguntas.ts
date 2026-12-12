
/**
 * Preguntas frecuentes de la landing. Una sola lista para la sección y para
 * los datos estructurados (`FAQPage` en app/page.tsx), así lo que lee Google
 * es lo mismo que lee la persona.
 *
 * "¿Cuánto cuesta?" salió el 2026-10-18, cuando los precios estaban en su
 * sección; desde el 2026-12-12 vuelve como «¿Cuánto cuesta para un
 * comercio?», porque los planes todavía no están anunciados. Sólo van respuestas que el producto ya cumple (y, desde el
 * 2026-12-12, las que dicen con franqueza lo que todavía no). Quedan afuera hasta tenerlas
 * validadas: quién es el empleador y si hace falta monotributo (asesoría
 * legal) y el medio de pago recomendado (auditoría de la landing,
 * 2026-10-12).
 */

export const PREGUNTA_INSTALAR = "¿Cómo la bajo al celular?";

export const PREGUNTAS: { pregunta: string; respuesta: string }[] = [
  // Las dos primeras son del 2026-12-12: la landing no decía que Oído todavía
  // no abrió (crítica de la landing, F3 y F19). Sin fecha: cuando haya una,
  // va acá y en `AvisoApertura.tsx`.
  {
    pregunta: "¿Ya funciona?",
    respuesta: "Todavía no hay turnos publicados: estamos por abrir. Ya podés crear tu cuenta y dejar tu perfil listo.",
  },
  {
    pregunta: "¿Cuándo abre?",
    respuesta:
      "Abrimos primero en Palermo y todavía no tenemos fecha confirmada. Si dejás tu perfil, te avisamos apenas abra.",
  },
  {
    pregunta: "¿Cuánto cuesta para un comercio?",
    respuesta: "Los planes se anuncian pronto. Si te anotás, te avisamos antes de que empiece a cobrarse.",
  },
  {
    pregunta: "¿En qué zonas funciona?",
    respuesta: "Abrimos primero en Palermo y después seguimos por el resto de la Ciudad de Buenos Aires.",
  },
  {
    pregunta: "¿Cómo le pago a quien trabaja?",
    respuesta: "Le pagás vos directo, como acuerden. Oído no cobra comisión ni pasa la plata por el medio.",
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
    respuesta: "No. Para trabajar no se paga nada, y el local te paga directo.",
  },
  {
    pregunta: PREGUNTA_INSTALAR,
    respuesta:
      "Desde esta misma página, gratis y sin pasar por ninguna tienda. En Android tocá Instalar; en iPhone, Compartir y después Agregar a inicio. Queda como cualquier app y te llegan los avisos al instante.",
  },
];
