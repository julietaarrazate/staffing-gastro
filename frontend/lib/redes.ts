/**
 * Las cuentas oficiales de Oído, todas «oidoapp». Una sola lista para los
 * datos estructurados (`sameAs` en `lib/seo.ts`) y para los íconos del pie
 * de la portada (`components/landing/LandingFooter.tsx`). Si se suma una
 * red, va acá (también sale en `llms.txt`, que se arma solo: `lib/llms.ts`).
 */
export type Red = { nombre: "Instagram" | "TikTok" | "X" | "LinkedIn"; url: string };

export const REDES: readonly Red[] = [
  { nombre: "Instagram", url: "https://www.instagram.com/oidoapp/" },
  { nombre: "TikTok", url: "https://www.tiktok.com/@oidoapp" },
  { nombre: "X", url: "https://x.com/oidoapp" },
  { nombre: "LinkedIn", url: "https://www.linkedin.com/company/oidoapp/" },
];
