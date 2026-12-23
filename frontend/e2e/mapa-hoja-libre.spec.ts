import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * U105 (G21): en el celular la hoja de tarjetas de /map tapaba los pines; al
 * abrir sólo asomaba la punta de uno. La cámara centraba el turno en el medio
 * del mapa, y el medio queda justo debajo del borde de la hoja (que cubre ~44%
 * del alto). Ahora el padding inferior de la cámara es el alto visible de la
 * hoja, así que el pin del turno activo cae arriba de ella.
 */

const WORKER_SESSION = {
  id: "user-1",
  email: "mozo@staffya.test",
  full_name: "Mozo Demo",
  role: "worker",
  status: "activo",
  is_active: true,
  is_verified: true,
};

const SHIFT = {
  id: "shift-1",
  company_id: "company-1",
  position: "mozo",
  quantity: 1,
  start_at: "2026-12-11T20:00:00-03:00",
  end_at: "2026-12-12T02:00:00-03:00",
  pay_amount: "45000",
  currency: "ARS",
  tips: false,
  meal: false,
  dress_code: null,
  urgent: false,
  address: "Gorriti 5000",
  city: "Palermo, CABA",
  latitude: -34.5875,
  longitude: -58.4257,
  title: null,
  description: null,
  status: "publicado",
  worker_profile_id: null,
  worker_name: null,
  en_route_latitude: null,
  en_route_longitude: null,
  en_route_at: null,
  check_in_latitude: null,
  check_in_longitude: null,
  check_in_at: null,
  check_out_latitude: null,
  check_out_longitude: null,
  check_out_at: null,
  paid_at: null,
  no_show_at: null,
  last_no_show_worker_profile_id: null,
  created_at: "2026-12-01T12:00:00-03:00",
  company_name: "Bar Demo",
  company_logo_url: null,
  company_verified: false,
  pay_band: "tipico",
};

/**
 * Una medida con la cámara quieta: tres lecturas iguales. Preguntar «¿ya
 * cumple?» mientras vuela daba verde o rojo según lo rápida que fuera la
 * máquina: el pin pasa por todos lados antes de llegar (2026-12-23).
 *
 * Antes espera a que el mapa sepa desde dónde mirar (acá, sin ubicación): hasta
 * entonces el pin ya se ve y la cámara está quieta, pero todavía no encuadró.
 */
async function asentado(page: Page, leer: () => Promise<number>): Promise<number> {
  // El aviso está dos veces: sobre el mapa en el celular y en el panel de la tablet.
  await expect(page.getByText(/No pudimos ubicarte/).filter({ visible: true })).toHaveCount(1, { timeout: 20_000 });
  const leidas: number[] = [];
  await expect
    .poll(
      async () => {
        leidas.push(Math.round(await leer()));
        const [a, b, c] = leidas.slice(-3);
        return leidas.length >= 3 && a === b && b === c;
      },
      { timeout: 15_000, intervals: [300] }
    )
    .toBe(true);
  return leidas[leidas.length - 1];
}

test("en el celular el pin del turno activo queda arriba de la hoja de tarjetas", async ({
  page,
}) => {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
      : route.continue()
  );
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/shifts/feed", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([SHIFT]) })
  );
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(WORKER_SESSION) })
  );

  await page.goto("/map");

  // El pin del turno (no el punto azul de la persona, que también es un marker).
  const pin = page.getByRole("button", { name: /^Turno de Mozo/ });
  await expect(pin).toBeVisible({ timeout: 20_000 });
  const handle = page.getByRole("button", { name: /Arrastrá o tocá para cambiar el tamaño/ });
  await expect(handle).toBeVisible();

  // El pin entero (no sólo la punta) en la franja libre: arriba de la hoja y
  // abajo del título y los filtros, que flotan sobre el mapa.
  await asentado(page, async () => (await pin.boundingBox())?.y ?? Number.NaN);
  const caja = (await pin.boundingBox())!;
  const hoja = (await handle.boundingBox())!;
  const filtros = (await page.getByRole("group", { name: "Filtrar turnos" }).boundingBox())!;
  expect(caja.y + caja.height).toBeLessThanOrEqual(hoja.y);
  expect(caja.y).toBeGreaterThanOrEqual(filtros.y + filtros.height);
});

test("al pasar de celular a escritorio y volver, el padding de la hoja sigue a la hoja", async ({
  page,
}) => {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
      : route.continue()
  );
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/shifts/feed", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([SHIFT]) })
  );
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(WORKER_SESSION) })
  );
  await page.goto("/map");

  const pin = page.getByRole("button", { name: /^Turno de Mozo/ }).first();
  const canvas = page.locator(".maplibregl-canvas").first();
  await expect(pin).toBeVisible({ timeout: 20_000 });

  // Desvío vertical del pin respecto del centro del mapa, ya asentada la cámara.
  const desvio = async () => {
    const p = await pin.boundingBox();
    const c = await canvas.boundingBox();
    if (!p || !c) return Number.NaN;
    return p.y + p.height / 2 - (c.y + c.height / 2);
  };

  // Celular: el pin está bien arriba del centro (la hoja ocupa abajo).
  const enCelular = await asentado(page, desvio);
  expect(enCelular).toBeLessThan(-60);

  // Escritorio: la hoja está oculta, no tiene que quedar padding. ADR-0033
  // (2026-12-08): desde `lg` `/map` lleva a `/buscar`, así que «escritorio» para
  // esta hoja es la tablet (800 px), donde el panel reemplaza a la hoja. Se
  // mide cuánto baja el pin al irse el padding (la mitad de la hoja) y no dónde
  // cae: eso también depende del encuadre de apertura, que en el celular deja
  // libre la parte de arriba (2026-12-19).
  await page.setViewportSize({ width: 800, height: 900 });
  await expect.poll(async () => (await desvio()) - enCelular, { timeout: 10_000 }).toBeGreaterThan(120);

  // Y de vuelta al celular, la hoja visible vuelve a dejar su franja libre.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => Math.abs((await desvio()) - enCelular), { timeout: 10_000 }).toBeLessThanOrEqual(5);
});
