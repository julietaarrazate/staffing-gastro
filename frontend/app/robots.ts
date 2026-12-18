import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Next.js sirve esto en /robots.txt. Base alineada con `metadataBase` del
// layout raíz (app/layout.tsx) y con `getPublicUrl` de la página pública del
// turno (app/turno/[id]/page.tsx).
const BASE_URL = SITE_URL;

/**
 * Le dice a los buscadores qué indexar. Permitimos las páginas públicas (la
 * landing, las páginas de contenido, legales y —clave para el loop de difusión por
 * WhatsApp— las páginas públicas de turno `/turno/[id]`) y bloqueamos todo lo
 * que vive detrás de sesión (feed, matches, chats, perfil, admin, suscripción,
 * mapa/búsqueda, fichas de comercio/trabajador) más el reseteo de contraseña,
 * que no aporta SEO y no debería aparecer en resultados. `/turno/` (público)
 * no choca con `/shifts` (la app).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/feed",
        "/my-shifts",
        "/chats",
        "/profile",
        "/admin",
        "/subscription",
        "/search",
        "/map",
        "/companies",
        "/workers",
        "/encuesta",
        "/recuperar",
        "/restablecer",
        // Pantallas de la app que no estaban en la lista (auditoría de SEO,
        // 2026-11-26): sin sesión son una cáscara vacía con el título genérico.
        "/shifts",
        "/support",
        "/assistant",
        "/favorites",
        "/bienvenida",
        "/verificar-email",
        "/buscar",
      ],
    },
    sitemap: `${BASE_URL}/sitemap.xml`,
  };
}
