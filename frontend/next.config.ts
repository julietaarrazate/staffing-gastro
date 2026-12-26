import { execSync } from "node:child_process";
import type { NextConfig } from "next";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// Versión de maplibre-gl instalada: versiona la URL de su worker
// (`lib/map/worker.ts`) para que Cloudflare pueda cachearlo un año
// (`scripts/cf-headers.mjs`). Se lee del package.json del paquete, al lado del
// mismo `dist/` que copia `scripts/copy-maplibre-worker.mjs`.
const MAPLIBRE_VERSION: string = JSON.parse(
  readFileSync(
    join(
      dirname(createRequire(join(process.cwd(), "package.json")).resolve("maplibre-gl/dist/maplibre-gl.mjs")),
      "..",
      "package.json",
    ),
    "utf8",
  ),
).version;

// La URL del backend se toma de NEXT_PUBLIC_API_URL si está definida
// (ej: .env.local en desarrollo apunta a localhost). Si no está definida
// —como en el build de producción de Vercel— cae al backend de Render.
// Se deja acá (y no en un .env.production) porque los .env están en
// .gitignore; este archivo sí se versiona y no es un secreto: las vars
// NEXT_PUBLIC_* se inlinean en el bundle del browser de todos modos.
const PROD_API_URL = "https://staffya-backend.onrender.com/api/v1";

// Identificador de este build: lo usa `/version.json` (servido sin caché) y el
// bundle del navegador (`NEXT_PUBLIC_BUILD_ID`, inlineado) para saber si hay
// una versión nueva (`components/ActualizadorVersion.tsx`). Sale del commit
// que construye Cloudflare/GitHub/Vercel; sin commit (build local) cae a la
// hora del build. Se calcula UNA vez por proceso de build.
// Sin variable de commit (build a mano), el commit del checkout: es el mismo
// aunque Next cargue esta config más de una vez durante el build.
function commitLocal(): string | undefined {
  try {
    return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return undefined;
  }
}

const BUILD_ID: string =
  process.env.NEXT_PUBLIC_BUILD_ID ||
  process.env.WORKERS_CI_COMMIT_SHA ||
  process.env.CF_PAGES_COMMIT_SHA ||
  process.env.GITHUB_SHA ||
  process.env.VERCEL_GIT_COMMIT_SHA ||
  commitLocal() ||
  `local-${Date.now().toString(36)}`;

const API_ORIGIN = new URL(process.env.NEXT_PUBLIC_API_URL ?? PROD_API_URL).origin;
const API_WS_ORIGIN = API_ORIGIN.replace(/^http/, "ws");

// Content-Security-Policy (R1.3, ver docs/reference/SECURITY.md). Mitiga el impacto de
// un eventual XSS (los tokens viven en localStorage). Se aplica sólo en
// producción: el dev server de Next necesita eval/inline para el hot reload.
// - script-src: Next inyecta bootstrap inline ('unsafe-inline'; nonces
//   requerirían middleware propio, se acepta el trade-off por ahora).
//   blob: habilita el worker de MapLibre en navegadores sin worker-src.
// - connect-src: API + WebSocket propios, el estilo/tiles vectoriales de
//   CARTO (ver ADR-0001) y Nominatim/OSM (geocoder gratis del alta de local
//   desde el mapa, ver ADR-0006 — sin esto el `fetch` del buscador de
//   direcciones queda bloqueado por CSP aunque la respuesta sea correcta).
// - img-src: sólo imágenes propias y las subidas a Cloudinary (2026-12-18,
//   revisión previa a la beta). Antes aceptaba cualquier `https:` por las
//   fotos demo de loremflickr/pravatar; el backend ya sólo guarda fotos de la
//   cuenta propia de Cloudinary, y una imagen de otro sitio no se muestra.
//   `api.cloudinary.com` también: el DNI y la selfie que revisa la admin se
//   ven con un link firmado que vence (`private_download_url`) y sale de ese
//   host. Sin él la cola de Verificación mostraba recuadros rotos (recorrida
//   previa a la beta, 2026-12-19).
// - accounts.google.com: botón "Continuar con Google" (Google Identity
//   Services, ver docs/reference/ACCESO_MODERNO.md) — el script se carga desde ahí
//   (script-src), el botón se renderiza en un iframe propio (frame-src) y el
//   flujo hace sus propias llamadas (connect-src). Sin esto el botón carga
//   pero el iframe queda bloqueado por `default-src 'self'`.
// `vercel.live` es la barra de comentarios de las vistas previas de Vercel:
// sólo hace falta ahí. En producción (y en Cloudflare, donde `VERCEL_ENV` no
// existe) no se habilita (auditoría de seguridad 2026-10-14).
const VERCEL_LIVE = process.env.VERCEL_ENV === "preview" ? " https://vercel.live" : "";

// Cloudflare Turnstile (anti-robots en login, registro y recuperar
// contraseña): su script y su
// iframe, sólo si está configurado (`lib/turnstile.ts`).
const TURNSTILE = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
  ? " https://challenges.cloudflare.com"
  : "";

// Cloudflare Web Analytics: cuenta visitas de forma agregada, sin cookies.
// El script lo inyecta Cloudflare en el borde (y ahí reporta al mismo dominio,
// que ya cubre 'self') o, si eso no alcanza, lo pone la app con
// `NEXT_PUBLIC_CF_ANALYTICS_TOKEN` (`components/MedicionVisitas.tsx`), que
// reporta a cloudflareinsights.com. Sin esto el navegador lo bloquea.
const CF_ANALYTICS_SCRIPT = " https://static.cloudflareinsights.com";
const CF_ANALYTICS_CONNECT = " https://cloudflareinsights.com";

// PostHog: medición de uso y grabación de la sesión (ADR-0044,
// `lib/analitica.ts`). PostHog y su grabador van empaquetados con la app, así
// que no suman ningún `script-src`: sólo `connect-src`, y sólo si hay clave.
// Son dos orígenes: adonde se mandan los eventos y la grabación, y de donde
// se lee (un pedido al arrancar) la configuración del proyecto, que en la
// nube de PostHog vive en `<región>-assets`. El grabador comprime en un
// worker armado desde un `blob:`, que `worker-src` y `script-src` ya permiten.
function origenesDePosthog(): string {
  if (!process.env.NEXT_PUBLIC_POSTHOG_KEY) return "";
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://eu.i.posthog.com";
  let origen: string;
  try {
    origen = new URL(host).origin;
  } catch {
    throw new Error(
      `NEXT_PUBLIC_POSTHOG_HOST tiene que ser una dirección completa (https://…), y es «${host}»`
    );
  }
  const nube = /^https:\/\/(eu|us)\.i\.posthog\.com$/.exec(origen);
  return nube ? ` ${origen} https://${nube[1]}-assets.i.posthog.com` : ` ${origen}`;
}
const POSTHOG_CONNECT = origenesDePosthog();

const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  `frame-src https://accounts.google.com${TURNSTILE}`,
  `script-src 'self' 'unsafe-inline' blob:${VERCEL_LIVE}${TURNSTILE}${CF_ANALYTICS_SCRIPT} https://accounts.google.com`,
  "style-src 'self' 'unsafe-inline'",
  `connect-src 'self' ${API_ORIGIN} ${API_WS_ORIGIN} https://basemaps.cartocdn.com https://*.basemaps.cartocdn.com https://nominatim.openstreetmap.org https://api.cloudinary.com${VERCEL_LIVE} https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io${CF_ANALYTICS_CONNECT}${POSTHOG_CONNECT} https://accounts.google.com`,
  "img-src 'self' data: blob: https://res.cloudinary.com https://api.cloudinary.com",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // HSTS propio: Vercel lo agregaba solo; en Cloudflare lo pone la app.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "geolocation=(self), microphone=(self), camera=()" },
];

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? PROD_API_URL,
    NEXT_PUBLIC_MAPLIBRE_VERSION: MAPLIBRE_VERSION,
    NEXT_PUBLIC_BUILD_ID: BUILD_ID,
  },
  generateBuildId: async () => BUILD_ID,
  async headers() {
    if (process.env.NODE_ENV !== "production") return [];
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
