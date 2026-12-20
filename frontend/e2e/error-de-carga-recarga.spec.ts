import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * Una pantalla que no recibe su código (señal floja, o la app abierta de antes
 * de un deploy) no queda trabada en «Algo salió mal»: la app recarga sola una
 * vez y la pantalla aparece. Si sigue sin llegar, no recarga en loop (`lib/recarga-por-error.ts`). Bug de Julieta del 2026-12-06: con el
 * invitado, la pestaña Chats mostraba «Algo salió mal» sin llegar a pedir nada
 * al servidor.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const WORKER = { id: "user-1", email: "w@oido.test", full_name: "Camila", role: "worker", status: "activo", is_active: true, is_verified: true };
const CHATS = [
  { shift_id: "s1", shift_title: "bartender", other_party_name: "Bar Mirasol", other_party_photo: null, last_message: "Dale.", last_message_at: new Date().toISOString(), unread_count: 0 },
];
const MENSAJES = [
  { id: "m1", shift_id: "s1", sender_user_id: "user-1", body: "Sí, llego 19:45.", created_at: new Date().toISOString(), read: true },
];

/** Corta los pedazos de código que la página todavía no bajó, hasta la
 * recarga número `cortarHasta` (1 = sólo la primera carga). Devuelve cuántas
 * cargas completas hubo. */
async function preparar(page: Page, cortarHasta: number) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(WORKER)));
  await page.route("**/api/v1/chats", (r) => r.fulfill(json(CHATS)));
  await page.route("**/api/v1/chats/s1/messages", (r) => r.fulfill(json(MENSAJES)));

  const cargas = { n: 0, listas: false };
  const vistos = new Set<string>();
  // Se cuenta al pedir el documento (no en `load`): los pedazos de la carga
  // nueva se piden antes de que termine.
  page.on("request", (req) => {
    if (req.isNavigationRequest() && req.frame() === page.mainFrame()) cargas.n += 1;
  });
  await page.route("**/_next/static/**/*.js", (route) => {
    const url = route.request().url();
    if (!cargas.listas || cargas.n > cortarHasta) {
      vistos.add(url);
      return route.continue();
    }
    return vistos.has(url) ? route.continue() : route.abort("failed");
  });
  return cargas;
}

test("si no llega el código de la pantalla, la app recarga sola y la pantalla aparece", async ({ page }) => {
  const cargas = await preparar(page, 1);
  await page.goto("/chats");
  await expect(page.getByRole("link", { name: /Bar Mirasol/ })).toBeVisible();
  cargas.listas = true;

  await page.getByRole("link", { name: /Bar Mirasol/ }).click();
  await expect(page.getByText("Sí, llego 19:45.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Algo salió mal")).toHaveCount(0);
  expect(cargas.n).toBe(2);
});

test("si sigue sin llegar, recarga una sola vez (sin loop)", async ({ page }) => {
  const cargas = await preparar(page, 99);
  await page.goto("/chats");
  await expect(page.getByRole("link", { name: /Bar Mirasol/ })).toBeVisible();
  cargas.listas = true;

  await page.getByRole("link", { name: /Bar Mirasol/ }).click();
  await expect.poll(() => cargas.n, { timeout: 15_000 }).toBe(2);
  // Sin conexión la página recargada tampoco recibe su código: no insiste.
  await page.waitForTimeout(3_000);
  expect(cargas.n).toBe(2);
});

/**
 * Pedido de Julieta, 2026-12-20: tras un deploy, la app abierta de antes mezcla
 * código viejo y nuevo y rompe con errores que no dicen «chunk» (`m.f is not a
 * function`). Con CUALQUIER error, si la versión servida es otra, la app
 * recarga sola (una vez).
 */
test("un error de dibujo con versión nueva servida recarga la app (y sin versión nueva no)", async ({ page }) => {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(WORKER)));
  await page.route("**/api/v1/chats", (r) => r.fulfill(json(CHATS)));

  let cargas = 0;
  page.on("request", (req) => {
    if (req.isNavigationRequest() && req.frame() === page.mainFrame()) cargas += 1;
  });
  let versionServida = "";
  await page.route("**/version.json*", async (route) => {
    if (!versionServida) {
      const real = await route.fetch();
      versionServida = ((await real.json()) as { version: string }).version;
    }
    // La primera carga la ve igual; tras armar el error, otra distinta; tras recargar, la del bundle.
    return route.fulfill(json({ version: versionDeLaRespuesta() }));
  });
  let fase: "igual" | "nueva" = "igual";
  const versionDeLaRespuesta = () => (fase === "nueva" && cargas < 2 ? `${versionServida}-otra` : versionServida);
  // Rotos sólo en la carga vieja; tras la recarga, la app nueva los lee bien.
  await page.route("**/api/v1/chats/s1/messages", (r) =>
    r.fulfill(json(cargas < 2 ? { roto: true } : MENSAJES)),
  );

  await page.goto("/chats");
  await expect(page.getByRole("link", { name: /Bar Mirasol/ })).toBeVisible();
  fase = "nueva";
  await page.getByRole("link", { name: /Bar Mirasol/ }).click();
  await expect.poll(() => cargas, { timeout: 15_000 }).toBe(2);
  await expect(page.getByText("Sí, llego 19:45.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Algo salió mal")).toHaveCount(0);
});

test("un error de dibujo sin versión nueva no recarga: muestra «Algo salió mal»", async ({ page }) => {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(WORKER)));
  await page.route("**/api/v1/chats", (r) => r.fulfill(json(CHATS)));
  await page.route("**/api/v1/chats/s1/messages", (r) => r.fulfill(json({ roto: true })));
  let cargas = 0;
  page.on("request", (req) => {
    if (req.isNavigationRequest() && req.frame() === page.mainFrame()) cargas += 1;
  });

  await page.goto("/chats");
  await page.getByRole("link", { name: /Bar Mirasol/ }).click();
  await expect(page.getByText("Algo salió mal")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1_500);
  expect(cargas).toBe(1);
});
