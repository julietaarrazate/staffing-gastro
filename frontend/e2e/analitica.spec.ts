import { gunzipSync } from "node:zlib";
import { test, expect, type Page, type Request } from "@playwright/test";
import { blockExternalHosts } from "./mocks";

/**
 * Medición de uso anónima con PostHog (ADR-0044, `lib/analitica.ts`).
 *
 * La clave se inlinea al compilar (`NEXT_PUBLIC_POSTHOG_KEY`). El build de los
 * E2E no la lleva, así que acá se prueba siempre lo que más importa: sin
 * clave no sale ningún pedido a PostHog. La segunda prueba corre sólo si el
 * build se hizo con la clave y Playwright recibe la misma variable:
 *
 *   NEXT_PUBLIC_POSTHOG_KEY=phc_prueba npm run build
 *   NEXT_PUBLIC_POSTHOG_KEY=phc_prueba npx playwright test e2e/analitica.spec.ts
 *
 * No va en la corrida de siempre porque con la clave puesta TODOS los specs
 * intentarían mandar eventos.
 */

const CLAVE = process.env.NEXT_PUBLIC_POSTHOG_KEY ?? "";
const ID = "3f2a9c1e-7b1d-4c55-9a0e-1234567890ab";

// PostHog descarta por su cuenta lo que parece un robot (el navegador sin
// ventana de Playwright lo parece): para ver los envíos hay que pasar por uno
// común. La prueba «sin clave» corre igual, para que no pase por ese descarte.
test.use({
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
});
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false })
  );
});

const esPosthog = (url: URL) => /(^|\.)posthog\.com$/.test(url.hostname);

/** Sin backend: nadie tiene sesión. */
async function sinSesion(page: Page) {
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ detail: "No autenticado" }),
    })
  );
}

/** El cuerpo de un envío a PostHog, como texto (puede venir comprimido). */
function cuerpo(request: Request): string {
  const crudo = request.postDataBuffer();
  if (!crudo) return "";
  try {
    return gunzipSync(crudo).toString("utf8");
  } catch {
    return crudo.toString("utf8");
  }
}

test("sin clave no sale ningún pedido a PostHog", async ({ page }) => {
  test.skip(CLAVE !== "", "Este build lleva la clave de PostHog.");
  const pedidos: string[] = [];
  page.on("request", (r) => {
    if (esPosthog(new URL(r.url()))) pedidos.push(r.url());
  });
  await sinSesion(page);

  await page.goto("/register?ref=grupo-de-mozos");
  await expect(page.getByRole("heading", { name: "Crear cuenta" })).toBeVisible();
  await page.goto(`/login?next=/workers/${ID}`);
  await expect(page.getByRole("button", { name: "Ingresar" })).toBeVisible();
  // Más que la espera de «página ociosa» y que el envío por tandas.
  await page.waitForTimeout(6000);

  expect(pedidos).toEqual([]);
  // Y el paquete ni se cargó: no hay rastro de PostHog en la página.
  expect(await page.evaluate(() => "posthog" in window || "__PosthogExtensions__" in window)).toBe(false);
});

test("con clave sólo salen eventos de la lista, con la ruta saneada", async ({ page }) => {
  test.skip(CLAVE === "", "Sólo con un build hecho con NEXT_PUBLIC_POSTHOG_KEY.");
  const envios: Request[] = [];
  const otros: string[] = [];
  const bloqueadosPorCsp: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text())) bloqueadosPorCsp.push(m.text());
  });
  await sinSesion(page);
  await page.route(
    (url) => esPosthog(url),
    (route) => {
      const url = new URL(route.request().url());
      // Sólo el envío de eventos: ni flags, ni configuración remota, ni scripts.
      if (url.hostname === "eu.i.posthog.com" && /^\/(e|batch|i\/v0\/e)\/?$/.test(url.pathname)) {
        envios.push(route.request());
      } else {
        otros.push(route.request().url());
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    }
  );

  await page.goto("/register?ref=grupo-secreto");
  await expect(page.getByRole("heading", { name: "Crear cuenta" })).toBeVisible();
  await page.goto(`/login?next=/workers/${ID}&aviso=secreto`);
  await expect(page.getByRole("button", { name: "Ingresar" })).toBeVisible();

  await expect.poll(() => envios.length, { timeout: 20_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(4000);

  const eventos = envios.flatMap((r) => {
    // `{ api_key, batch: [evento, …] }`
    const datos = JSON.parse(cuerpo(r)) as {
      batch: { event: string; properties: Record<string, unknown> }[];
    };
    return datos.batch;
  });
  expect(eventos.map((e) => e.event)).toContain("$pageview");
  for (const e of eventos) {
    expect(e.event).toBe("$pageview");
    expect(e.properties.rol).toBe("sin_sesion");
    expect(["/register", "/login"]).toContain(e.properties.ruta);
    expect(e.properties.$current_url).toMatch(/^https:\/\/[^/]+\/(register|login)$/);
    expect(e).not.toHaveProperty("$set");
    expect(e).not.toHaveProperty("$set_once");
  }
  const todo = envios.map(cuerpo).join("\n");
  expect(todo).not.toContain(ID);
  expect(todo).not.toContain("secreto");
  expect(todo).not.toContain("$referrer");
  expect(todo).not.toContain("title");
  expect(otros).toEqual([]);
  expect(bloqueadosPorCsp).toEqual([]);
  // Nada guardado en el dispositivo.
  const guardado = await page.evaluate(() => ({
    cookies: document.cookie,
    local: Object.keys(localStorage).filter((k) => /^ph_|posthog/i.test(k)),
    sesion: Object.keys(sessionStorage).filter((k) => /^ph_|posthog/i.test(k)),
  }));
  expect(guardado.cookies).not.toMatch(/ph_|posthog/i);
  expect(guardado.local).toEqual([]);
  expect(guardado.sesion).toEqual([]);
});
