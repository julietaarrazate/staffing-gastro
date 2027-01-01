import { test, expect, type Page } from "@playwright/test";
import { deContrato } from "./contrato";
import { blockExternalHosts, injectSession, mockEmptyNotifications, mockWsTicket, skipSplash } from "./mocks";

/** «Tus locales» del comercio (ADR-0063): listar, sumar, editar, rechazado y el 409. */

const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

type Local = Record<string, unknown> & { id: string };
const local = (id: string, name: string, address: string, status: string, extra: Record<string, unknown> = {}): Local => ({
  id,
  name,
  address,
  city: `${name}, CABA`,
  latitude: -34.587,
  longitude: -58.43,
  is_main: false,
  status,
  rejection_reason: null,
  ...extra,
});

const TRES = () => [
  local("l1", "Palermo", "Thames 1810", "validado", { is_main: true }),
  local("l2", "Colegiales", "Conde 1002", "en_revision"),
  local("l3", "Chacarita", "Av. Corrientes 6271", "rechazado", { rejection_reason: "La dirección está incompleta" }),
];

const THAMES_2000 = {
  lat: "-34.59",
  lon: "-58.42",
  address: { road: "Thames", house_number: "2000", suburb: "Palermo", "ISO3166-2-lvl4": "AR-C" },
};

/** La API con su lista en memoria; `escritura` reemplaza la respuesta de los pedidos que cambian. */
async function preparar(page: Page, { locales = TRES(), escritura }: { locales?: Local[]; escritura?: ReturnType<typeof json> } = {}) {
  let lista = locales;
  const mandado: { metodo: string; ruta: string; cuerpo: Record<string, unknown> | null }[] = [];
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockWsTicket(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(deContrato("auth_me_employer"))));
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json(deContrato("perfil_comercio", { name: "Bar Lavalle" }))));
  await page.route("**/api/v1/companies/me/locations**", (r) => {
    const req = r.request();
    const metodo = req.method();
    if (metodo === "GET") return r.fulfill(json(lista));
    const ruta = new URL(req.url()).pathname.replace(/^.*\/api\/v1/, "");
    const cuerpo = req.postDataJSON() as Record<string, unknown> | null;
    mandado.push({ metodo, ruta, cuerpo });
    if (escritura) return r.fulfill(escritura);
    const id = ruta.split("/").pop()!;
    if (metodo === "POST") {
      const nuevo = { ...local("l9", "x", "x", "en_revision"), ...cuerpo, id: "l9" };
      lista = [...lista, nuevo];
      return r.fulfill(json(nuevo, 201));
    }
    if (metodo === "DELETE") {
      lista = lista.filter((l) => l.id !== id);
      return r.fulfill({ status: 204, body: "" });
    }
    lista = lista.map((l) => (l.id === id ? { ...l, ...cuerpo, status: "en_revision", rejection_reason: null } : l));
    return r.fulfill(json(lista.find((l) => l.id === id)));
  });
  await page.route(/nominatim\.openstreetmap\.org\/search/, (r) =>
    r.fulfill({ ...json([THAMES_2000]), headers: { "Access-Control-Allow-Origin": "*" } })
  );
  return mandado;
}

const fila = (page: Page, nombre: string) => page.getByTestId("local").filter({ hasText: nombre });

test("el perfil resume los locales y lleva a la lista con cada estado", async ({ page }) => {
  await preparar(page);
  await page.goto("/profile");
  const entrada = page.getByRole("link", { name: /Tus locales/ });
  await expect(entrada).toContainText("1 validado · 1 en revisión · 1 rechazado");
  await entrada.click();

  await expect(page).toHaveURL("/profile/locales");
  await expect(page.getByRole("heading", { level: 1, name: "Tus locales" })).toBeVisible();
  await expect(fila(page, "Palermo")).toContainText("Validado");
  await expect(fila(page, "Colegiales")).toContainText("En revisión");
  await expect(fila(page, "Chacarita")).toContainText("Rechazado");
  await expect(fila(page, "Chacarita")).toContainText("La dirección está incompleta");
  await expect(fila(page, "Chacarita")).toContainText("Corregir");
  await expect(page.getByTestId("barra-de-locales")).toContainText("1 en revisión");
});

test("sumar un local: la dirección se elige y el nombre viene propuesto", async ({ page }) => {
  const mandado = await preparar(page);
  await page.goto("/profile/locales");
  await page.getByRole("button", { name: /Sumar otro local/ }).click();

  const hoja = page.getByRole("dialog", { name: "Sumar un local" });
  const guardar = hoja.getByRole("button", { name: "Guardar" });
  await expect(guardar).toBeDisabled();
  await expect(hoja.getByLabel("Nombre del local")).toHaveCount(0);
  await hoja.getByLabel("Buscar dirección").fill("Thames 2000");
  await hoja.getByRole("button", { name: "Buscar", exact: true }).click();
  await hoja.getByRole("button", { name: /Thames 2000/ }).click();
  await expect(hoja.getByLabel("Nombre del local")).toHaveValue("Palermo");
  await hoja.getByLabel("Nombre del local").fill("Palermo 2");
  await guardar.click();

  await expect(hoja).toBeHidden();
  await expect(fila(page, "Palermo 2")).toContainText("En revisión");
  expect(mandado).toEqual([
    {
      metodo: "POST",
      ruta: "/companies/me/locations",
      cuerpo: { name: "Palermo 2", address: "Thames 2000", city: "Palermo, CABA", latitude: -34.59, longitude: -58.42 },
    },
  ]);
});

test("un rechazado muestra el motivo y se corrige; el principal no se borra", async ({ page }) => {
  const mandado = await preparar(page);
  await page.goto("/profile/locales");

  await fila(page, "Palermo").click();
  const hoja = page.getByRole("dialog", { name: "Editar local" });
  await expect(hoja.getByText("Es tu local principal")).toBeVisible();
  await expect(hoja.getByRole("button", { name: "Borrar este local" })).toHaveCount(0);
  await hoja.getByRole("button", { name: "Cerrar" }).click();
  await expect(hoja).toBeHidden();

  await fila(page, "Chacarita").click();
  await expect(hoja).toContainText("La dirección está incompleta");
  await hoja.getByRole("textbox", { name: "Dirección", exact: true }).fill("Av. Corrientes 6271, local 2");
  await hoja.getByRole("button", { name: "Guardar" }).click();
  await expect(fila(page, "Chacarita")).toContainText("En revisión");
  expect(mandado[0]).toMatchObject({ metodo: "PUT", ruta: "/companies/me/locations/l3", cuerpo: { address: "Av. Corrientes 6271, local 2" } });
});

test("borrar una sucursal pide confirmación", async ({ page }) => {
  const mandado = await preparar(page);
  await page.goto("/profile/locales");
  await fila(page, "Colegiales").click();
  await page.getByRole("button", { name: "Borrar este local" }).click();
  expect(mandado).toEqual([]);
  await page.getByRole("button", { name: "Borrar local" }).click();
  await expect(fila(page, "Colegiales")).toHaveCount(0);
  expect(mandado[0]).toMatchObject({ metodo: "DELETE", ruta: "/companies/me/locations/l2" });
});

test("409: avisa con el mensaje del servidor y vuelve a pedir la lista", async ({ page }) => {
  const detail = "Tu local cambió mientras lo guardabas. Volvé a abrirlo y probá de nuevo.";
  await preparar(page, { escritura: json({ detail }, 409) });
  await page.goto("/profile/locales");
  await fila(page, "Colegiales").click();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(detail)).toBeVisible();
});

test("422: el motivo del servidor se ve en la hoja", async ({ page }) => {
  const detail = "Ya tenés cargado ese lugar: es «Palermo».";
  await preparar(page, { escritura: json({ detail }, 422) });
  await page.goto("/profile/locales");
  await fila(page, "Colegiales").click();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("dialog").getByText(detail)).toBeVisible();
});

test("sin locales invita a cargar el primero; si falla la carga se reintenta", async ({ page }) => {
  await preparar(page, { locales: [] });
  let fallar = true;
  await page.route("**/api/v1/companies/me/locations", (r) =>
    fallar ? r.fulfill(json({ detail: "Se rompió" }, 500)) : r.fallback()
  );
  await page.goto("/profile/locales");
  await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible({ timeout: 20_000 });
  fallar = false;
  await page.getByRole("button", { name: "Reintentar" }).click();
  await page.getByRole("button", { name: "Cargar mi local" }).click();
  await expect(page.getByRole("dialog", { name: "Sumar un local" })).toBeVisible();
});
