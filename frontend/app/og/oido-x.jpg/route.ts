import { OG_WIDE, respuestaConLaMiniatura } from "@/lib/og-brand";

/**
 * La miniatura apaisada, para X, en una dirección fija que lleva la fecha del
 * dibujo (`X_IMAGE_URL` en `lib/og.ts`). La anterior, `/twitter-image`, sigue
 * respondiendo con esta misma imagen por los links ya publicados: la copia
 * `scripts/cf-static-assets.mjs`.
 */
export const dynamic = "force-static";

export function GET() {
  return respuestaConLaMiniatura(OG_WIDE);
}
