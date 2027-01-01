import { test, expect, type Page } from "@playwright/test";
import { deContrato } from "./contrato";
import { blockExternalHosts, injectSession, mockEmptyNotifications, mockWsTicket, skipSplash } from "./mocks";

/** «Para validar» (ADR-0063): la cola, validar, rechazar con motivo y el 409. */

const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

const pendiente = (id: string, name: string, address: string, extra: Record<string, unknown> = {}) => ({
  id,
  company_id: `c-${id}`,
  company_user_id: `u-${id}`,
  company_name: "La Esquina",
  business_verified: false,
  company_validated_locations: 0,
  name,
  address,
  city: `${name}, CABA`,
  latitude: -34.575,
  longitude: -58.449,
  is_main: true,
  status: "en_revision",
  updated_at: "2026-12-30T12:00:00Z",
  ...extra,
});

async function preparar(page: Page, { escritura }: { escritura?: ReturnType<typeof json> } = {}) {
  let cola = [
    pendiente("a", "Colegiales", "Conde 1002"),
    pendiente("b", "Palermo", "Thames 1810", { business_verified: true, company_validated_locations: 2, is_main: false }),
  ];
  const mandado: { ruta: string; cuerpo: unknown }[] = [];
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockWsTicket(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(deContrato("auth_me_admin"))));
  await page.route("**/api/v1/auth/2fa", (r) => r.fulfill(json({ enabled: true, enabled_at: null, recovery_codes_left: 8 })));
  await page.route("**/api/v1/admin/locations/**", (r) => {
    const req = r.request();
    const ruta = new URL(req.url()).pathname.replace(/^.*\/api\/v1/, "");
    if (ruta === "/admin/locations/pending/summary") return r.fulfill(json({ total: cola.length }));
    if (req.method() === "GET") return r.fulfill(json({ total: cola.length, items: cola }));
    mandado.push({ ruta, cuerpo: req.postDataJSON() });
    if (escritura) {
      // El comercio lo mudó mientras se miraba.
      cola = cola.map((l) => (l.id === "a" ? { ...l, address: "Conde 1500" } : l));
      return r.fulfill(escritura);
    }
    const id = ruta.split("/")[3];
    const decidido = cola.find((l) => l.id === id);
    cola = cola.filter((l) => l.id !== id);
    return r.fulfill(json(decidido));
  });
  return mandado;
}

const abierto = (page: Page) => page.getByTestId("local-abierto");

test("muestra lo que hay para decidir y valida sobre lo que se vio", async ({ page }) => {
  const mandado = await preparar(page);
  await page.goto("/admin/locales");

  await expect(page.getByText("2 locales esperan")).toBeVisible();
  await expect(abierto(page)).toContainText("La Esquina · Colegiales");
  await expect(abierto(page)).toContainText("Local principal");
  await expect(abierto(page)).toContainText("Negocio sin verificar");
  await expect(abierto(page)).toContainText("Es su primer local");
  await expect(abierto(page).getByRole("link", { name: "Ver la ficha del comercio" })).toHaveAttribute("href", "/admin/personas/u-a");
  const mapa = abierto(page).getByRole("link", { name: "Buscar en el mapa" });
  await expect(mapa).toHaveAttribute("target", "_blank");
  await expect(mapa).toHaveAttribute(
    "href",
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("La Esquina, Conde 1002, Colegiales, CABA")}`
  );
  await expect(page.getByRole("button", { name: "Validar", exact: true })).toHaveCount(1);

  await abierto(page).getByRole("button", { name: "Validar" }).click();
  await expect(abierto(page)).toContainText("La Esquina · Palermo");
  await expect(abierto(page)).toContainText("Sucursal");
  await expect(abierto(page)).toContainText("Negocio verificado");
  await expect(abierto(page)).toContainText("Ya tiene 2 locales validados");
  expect(mandado).toEqual([
    {
      ruta: "/admin/locations/a/validate",
      cuerpo: { address: "Conde 1002", city: "Colegiales, CABA", latitude: -34.575, longitude: -58.449 },
    },
  ]);

  await abierto(page).getByRole("button", { name: "Validar" }).click();
  await expect(page.getByText("No hay locales para validar")).toBeVisible();
});

test("un renglón cerrado se abre y el rechazo pide el motivo", async ({ page }) => {
  const mandado = await preparar(page);
  await page.goto("/admin/locales");

  await page.getByRole("button", { name: /Thames 1810/ }).click();
  await expect(abierto(page)).toContainText("La Esquina · Palermo");
  await abierto(page).getByRole("button", { name: "Rechazar" }).click();

  const hoja = page.getByRole("dialog", { name: "¿Por qué no se valida?" });
  const enviar = hoja.getByRole("button", { name: "Rechazar local" });
  await expect(enviar).toBeDisabled();
  await hoja.getByRole("button", { name: "No encontramos el local en esa dirección" }).click();
  await hoja.getByLabel("Otro motivo").fill("Ahí hay una casa");
  await enviar.click();

  await expect(hoja).toBeHidden();
  await expect(abierto(page)).toContainText("La Esquina · Colegiales");
  await expect(page.getByTestId("local-cerrado")).toHaveCount(0);
  expect(mandado).toEqual([
    {
      ruta: "/admin/locations/b/reject",
      cuerpo: { address: "Thames 1810", city: "Palermo, CABA", latitude: -34.575, longitude: -58.449, reason: "Ahí hay una casa" },
    },
  ]);
});

test("409: avisa y vuelve a pedir la cola", async ({ page }) => {
  const detail = "El comercio cambió el lugar mientras revisabas. Miralo de nuevo.";
  await preparar(page, { escritura: json({ detail }, 409) });
  await page.goto("/admin/locales");
  await abierto(page).getByRole("button", { name: "Validar" }).click();
  await expect(page.getByText(detail)).toBeVisible();
  await expect(abierto(page)).toContainText("Conde 1500");
});

test("el menú muestra cuántos esperan; con un servidor de antes no se rompe nada", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await preparar(page);
  await page.goto("/admin/locales");
  const menu = page.getByRole("navigation", { name: "Secciones del panel" });
  await expect(menu.getByRole("link", { name: "Locales 2" })).toBeVisible();

  await page.route("**/api/v1/admin/locations/pending/summary", (r) => r.fulfill(json({ detail: "Not Found" }, 404)));
  await page.reload();
  await expect(menu.getByRole("link", { name: "Locales", exact: true })).toBeVisible();
});
