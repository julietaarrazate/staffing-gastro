/**
 * "Invitá a tu comercio": el trabajador le pasa Oído al local donde trabaja
 * (o donde le gustaría trabajar) por WhatsApp. Es la forma más barata de
 * sumar comercios, que es lo que le falta a la beta: el trabajador ya conoce
 * al encargado y el mensaje le llega de alguien de confianza, no de un
 * anuncio. Idea tomada de TitoFree ("Invitá a tu jefe"), que la usa como su
 * principal canal de crecimiento.
 *
 * El link abre el alta ya en "Comercio" (`/register?rol=comercio`), así quien
 * lo recibe no tiene que adivinar qué tipo de cuenta crear.
 */
import { SITE_URL } from "@/lib/site";

export const BUSINESS_INVITE_URL = `${SITE_URL}/register?rol=comercio`;

/** Mensaje listo para mandar. Habla del problema del comercio (quedarse sin
 * gente a último momento), no de la app. */
export function buildBusinessInviteText(): string {
  return (
    "Te paso Oído, una app para cubrir turnos en gastronomía: si te falta alguien, " +
    "publicás el turno y te avisan los que están cerca y disponibles. " +
    `Sin comisión por turno: ${BUSINESS_INVITE_URL}`
  );
}

/** Abre el share sheet del teléfono (o WhatsApp Web si no hay), igual que
 * compartir un turno (`lib/shift-share.ts`). */
export function shareBusinessInvite(): void {
  const text = buildBusinessInviteText();

  if (typeof navigator !== "undefined" && "share" in navigator) {
    navigator.share({ title: "Oído", text }).catch(() => {
      // El usuario canceló el share sheet: no es un error.
    });
    return;
  }

  const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
  window.open(waUrl, "_blank", "noopener,noreferrer");
}

/** Link público de la encuesta para locales (`/encuesta`), con `ref=whatsapp`
 * para saber de dónde llegó cada respuesta. */
export const ENCUESTA_URL = `${SITE_URL}/encuesta?ref=whatsapp`;

/** Mensaje corto para invitar a un dueño o encargado a contestar la encuesta. */
export function buildEncuestaText(): string {
  return (
    "Hola! Soy de Oído, una app para cubrir turnos en gastronomía. " +
    "¿Me ayudás con una encuesta de 2 minutos sobre cómo armás el equipo en tu local? " +
    `Es acá: ${ENCUESTA_URL}`
  );
}

/** Link de WhatsApp con el mensaje de la encuesta ya escrito. */
export function encuestaWhatsAppHref(): string {
  return `https://wa.me/?text=${encodeURIComponent(buildEncuestaText())}`;
}
