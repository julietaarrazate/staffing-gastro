/**
 * Compartir Oído desde la landing (pedido de Julieta, 2026-11-18): un link
 * directo para pasarle la página a alguien, sin que moleste a la vista. Vive
 * en el pie, al lado de lo legal (`components/landing/CompartirLanding.tsx`).
 *
 * El texto le habla a los dos lados, como la landing, y no promete tiempos.
 * Mismo camino que compartir un turno (`lib/shift-share.ts`): el menú de
 * compartir del teléfono si existe, y si no, WhatsApp.
 *
 * El link lleva `?ref=compartir` (2026-12-23): la cuenta que se cree desde ahí
 * queda con ese origen (`lib/origen-alta.ts`), y con la red si se reconoce
 * («x/compartir»). WhatsApp no avisa de dónde viene la gente: sin código, esas
 * cuentas serían «directo».
 */
import { REF_COMPARTIR } from "@/lib/origen-alta";
import { SITE_URL } from "@/lib/site";

export const LANDING_SHARE_URL = `${SITE_URL}/?ref=${REF_COMPARTIR}`;

export const LANDING_SHARE_TEXT =
  "Te paso Oído: personal gastronómico en Buenos Aires. Para locales que necesitan cubrir un turno y para quienes buscan turnos cerca.";

export function shareLanding(): void {
  if (typeof navigator !== "undefined" && "share" in navigator) {
    // El link va aparte del texto: con los dos juntos WhatsApp lo repite.
    navigator.share({ title: "Oído", text: LANDING_SHARE_TEXT, url: LANDING_SHARE_URL }).catch(() => {
      // Se canceló el menú de compartir: no es un error.
    });
    return;
  }
  const waUrl = `https://wa.me/?text=${encodeURIComponent(`${LANDING_SHARE_TEXT} ${LANDING_SHARE_URL}`)}`;
  window.open(waUrl, "_blank", "noopener,noreferrer");
}
