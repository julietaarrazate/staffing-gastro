import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications } from "./mocks";

/**
 * Un solo criterio para dónde abre un mapa (`centroDelMapa`,
 * `lib/map/centro-del-mapa.ts`; recorrida previa a la beta, Julieta,
 * 2026-12-20). Sin referencia real el mapa muestra CABA de lejos SIN el punto
 * azul: nunca el Obelisco o Retiro como si fueran «tu ubicación». Con una
 * referencia (GPS, zona del perfil, el local) va el punto, y con resultados
 * cerca el mapa encuadra la referencia y los más cercanos.
 */

const CABA = { lat: -34.6037, lng: -58.3816 };
const ZONA_PALERMO = { lat: -34.5775, lng: -58.4256 };
const LOCAL = { lat: -34.5875, lng: -58.4257 };

function sesion(role: "worker" | "employer" | "admin") {
  return { id: "user-1", email: "demo@staffya.com", full_name: "Demo", role, status: "activo", is_active: true, is_verified: true };
}

function turno(id: string, companyName: string, latitude: number, longitude: number) {
  return {
    id,
    company_id: `company-${id}`,
    position: "mozo",
    quantity: 1,
    start_at: "2026-12-28T20:00:00-03:00",
    end_at: "2026-12-28T23:00:00-03:00",
    pay_amount: "45000",
    currency: "ARS",
    tips: true,
    dress_code: null,
    urgent: false,
    address: null,
    city: "CABA",
    latitude,
    longitude,
    title: null,
    description: null,
    status: "buscando_personal",
    worker_profile_id: null,
    created_at: "2026-12-19T12:00:00-03:00",
    company_name: companyName,
    company_logo_url: null,
  };
}

// Uno en Palermo y otro en San Telmo: los dos dentro de 15 km del centro.
const TURNOS = [turno("t-palermo", "Bar Palermo", -34.582, -58.43), turno("t-telmo", "Bar San Telmo", -34.6212, -58.3731)];

// Como las manda el servidor (ADR-0059): quien está «Disponible ahora» trae su
// distancia y su punto; la gente de la zona, sólo su zona.
const PERSONAS = [
  {
    profile_id: "wp-1", user_id: "u-1", full_name: "Juan Perez", photo_url: null, rating: 4.5, distance_km: 1.2, latitude: -34.6, longitude: -58.44,
    skills: ["mozo"], is_live: true, position_updated_at: new Date().toISOString(), zone: "Caballito, CABA",
  },
  {
    profile_id: "wp-2", user_id: "u-2", full_name: "Ana Zona", photo_url: null, rating: 4.2, distance_km: null, latitude: null, longitude: null,
    skills: ["mozo"], is_live: false, position_updated_at: null, zone: "Palermo, CABA",
  },
];

const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

async function preparar(
  page: Page,
  role: "worker" | "employer" | "admin",
  opciones: { zona?: boolean; local?: boolean; turnos?: unknown[] } = {}
) {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(sesion(role))));
  await page.route("**/api/v1/shifts/feed**", (r) => r.fulfill(json(opciones.turnos ?? TURNOS)));
  await page.route("**/api/v1/applications/mine*", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/workers/me/available-now", (r) => r.fulfill(json({ active: false, until: null })));
  await page.route("**/api/v1/workers/me/profile", (r) =>
    role === "worker"
      ? r.fulfill(json({ id: "wp-1", city: opciones.zona ? "Palermo" : null, latitude: opciones.zona ? ZONA_PALERMO.lat : null, longitude: opciones.zona ? ZONA_PALERMO.lng : null, skills: ["mozo"] }))
      : r.fulfill({ status: 404, contentType: "application/json", body: '{"detail":"No encontrado"}' })
  );
  await page.route("**/api/v1/companies/me/profile", (r) =>
    r.fulfill(
      json({
        id: "company-1",
        user_id: "user-1",
        name: "Bar Central",
        address: opciones.local ? "Honduras 5200, Palermo" : null,
        city: opciones.local ? "Palermo, CABA" : null,
        latitude: opciones.local ? LOCAL.lat : null,
        longitude: opciones.local ? LOCAL.lng : null,
      })
    )
  );
  const busquedas: URL[] = [];
  await page.route("**/api/v1/matching/search**", (r) => {
    busquedas.push(new URL(r.request().url()));
    return r.fulfill(json(PERSONAS));
  });
  return busquedas;
}

/** El punto azul de «vos estás acá», dentro del mapa visible. */
const punto = (page: Page) => page.locator(".maplibregl-map .puck-punto").filter({ visible: true });

/** Todos los marcadores (salvo el punto) caen dentro del recuadro del mapa. */
async function marcadoresAdentro(page: Page, mapa = page.locator(".maplibregl-map").filter({ visible: true }).first()) {
  await page.waitForTimeout(1800); // vuelo y encuadre
  const caja = (await mapa.boundingBox())!;
  const marcadores = mapa.locator(".maplibregl-marker");
  const n = await marcadores.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const b = (await marcadores.nth(i).boundingBox())!;
    expect(b.x + b.width / 2).toBeGreaterThan(caja.x);
    expect(b.x + b.width / 2).toBeLessThan(caja.x + caja.width);
    expect(b.y + b.height / 2).toBeGreaterThan(caja.y);
    expect(b.y + b.height / 2).toBeLessThan(caja.y + caja.height);
  }
}

test.describe("trabajador en el Mapa sin GPS", () => {
  test("sin zona en el perfil: CABA de lejos, sin punto azul y sin distancias inventadas", async ({ page }) => {
    await preparar(page, "worker", { zona: false });
    await page.goto("/map");
    await expect(page.getByRole("heading", { name: "Turnos en el centro de Buenos Aires" }).first()).toBeVisible();
    await expect(page.locator(".maplibregl-marker").first()).toBeAttached();
    await expect(punto(page)).toHaveCount(0);
    // Las tarjetas no dicen «a X km» medidos desde el Obelisco.
    const tarjetas = page.getByRole("button", { name: /^Mozo\/a Bar / });
    await expect(tarjetas).toHaveCount(2);
    for (let i = 0; i < 2; i++) await expect(tarjetas.nth(i)).not.toContainText(/\d+(,\d+)? ?(km|m)\b/);
    await marcadoresAdentro(page);
  });

  test("con zona en el perfil: mide desde la zona, con el punto", async ({ page }) => {
    await preparar(page, "worker", { zona: true });
    await page.goto("/map");
    await expect(page.getByRole("heading", { name: /cerca de tu zona/ }).first()).toBeVisible();
    await expect(punto(page)).toHaveCount(1);
    await marcadoresAdentro(page);
  });
});

test("el admin en el Mapa sin GPS: CABA de lejos, sin punto azul", async ({ page }) => {
  await preparar(page, "admin");
  await page.goto("/map");
  await expect(page.getByRole("heading", { name: "Turnos en el centro de Buenos Aires" }).first()).toBeVisible();
  await expect(page.locator(".maplibregl-marker").first()).toBeAttached();
  await expect(punto(page)).toHaveCount(0);
});

test.describe("Buscar personas", () => {
  test("el admin sin GPS busca en la ciudad, lo dice y no pone el punto en el Obelisco", async ({ page }) => {
    const busquedas = await preparar(page, "admin");
    await page.goto("/search");
    await expect(page.getByTestId("search-origin").filter({ visible: true })).toHaveText("No pudimos ubicarte: se busca en toda la ciudad");
    await expect(page.getByRole("heading", { name: /en Buenos Aires/ }).first()).toBeVisible();
    await expect.poll(() => busquedas.length).toBeGreaterThan(0);
    expect(Number(busquedas[0].searchParams.get("latitude"))).toBeCloseTo(CABA.lat, 4);
    // La distancia que manda la API es desde el centro de la ciudad, no «de vos»: no se muestra.
    await expect(page.getByText("Juan Perez").first()).toBeAttached();
    await expect(page.getByText("1,2 km")).toHaveCount(0);
    await expect(page.locator(".maplibregl-marker").first()).toBeAttached();
    await expect(punto(page)).toHaveCount(0);
  });

  test("el comercio con local: el punto en el local y las personas cercanas en el encuadre", async ({ page }) => {
    await preparar(page, "employer", { local: true });
    await page.goto("/search");
    await expect(page.getByTestId("search-origin").filter({ visible: true })).toContainText("Desde tu local");
    await expect(punto(page)).toHaveCount(1);
    await marcadoresAdentro(page);
  });
});

test.describe("Buscar turnos en la compu", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("sin «Estoy acá» ni zona: el mapa no inventa el punto", async ({ page }) => {
    await preparar(page, "worker", { zona: false });
    await page.goto("/buscar");
    const mapa = page.getByTestId("buscar-mapa");
    await expect(mapa.locator(".maplibregl-marker").first()).toBeAttached();
    await expect(mapa.locator(".puck-punto")).toHaveCount(0);
    await marcadoresAdentro(page, mapa.locator(".maplibregl-map"));
  });

  test("con zona en el perfil: el punto en la zona y los turnos cercanos en el encuadre", async ({ page }) => {
    await preparar(page, "worker", { zona: true });
    await page.goto("/buscar");
    const mapa = page.getByTestId("buscar-mapa");
    await expect(mapa.locator(".puck-punto")).toHaveCount(1);
    await marcadoresAdentro(page, mapa.locator(".maplibregl-map"));
  });
});

/**
 * Un GPS que no contesta hasta que la prueba lo decide (el cartel de permiso
 * sin responder): `window.__gpsLlega(lat, lng)` lo hace contestar.
 */
async function gpsQueNoContesta(page: Page) {
  await page.addInitScript(() => {
    const pendientes: PositionCallback[] = [];
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (ok: PositionCallback) => void pendientes.push(ok),
        watchPosition: () => 0,
        clearWatch: () => {},
      },
    });
    (window as unknown as { __gpsLlega: (lat: number, lng: number) => void }).__gpsLlega = (lat, lng) => {
      for (const ok of pendientes.splice(0)) {
        ok({ coords: { latitude: lat, longitude: lng, accuracy: 10 }, timestamp: Date.now() } as GeolocationPosition);
      }
    };
  });
}

test.describe("Mapa con un GPS que no contesta", () => {
  test("a los 8 s deja de esperar: mide desde la zona, con el punto, y encuadra", async ({ page }) => {
    await gpsQueNoContesta(page);
    await preparar(page, "worker", { zona: true });
    await page.goto("/map");
    await expect(page.locator(".maplibregl-marker").first()).toBeAttached();
    // Esperando al GPS: sin punto.
    await expect(punto(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /cerca de tu zona/ }).first()).toBeVisible({ timeout: 12_000 });
    await expect(punto(page)).toHaveCount(1);
    await marcadoresAdentro(page);
  });

  test("si el GPS llega tarde, manda: recupera los turnos cerca de él y vuelve a encuadrar", async ({ page }) => {
    // La persona está en La Plata (a ~55 km de su zona en Palermo): el turno de
    // La Plata queda afuera mientras se mide desde la zona y vuelve con el GPS.
    const LA_PLATA = { lat: -34.9214, lng: -57.9545 };
    const turnos = [...TURNOS, turno("t-plata", "Bar La Plata", -34.92, -57.95)];
    await gpsQueNoContesta(page);
    await preparar(page, "worker", { zona: true, turnos });
    await page.goto("/map");
    await expect(page.getByRole("heading", { name: /cerca de tu zona/ }).first()).toBeVisible({ timeout: 12_000 });
    const tarjetas = page.getByRole("button", { name: /^Mozo\/a Bar / });
    await expect(tarjetas).toHaveCount(2);
    await expect(page.getByText("Bar La Plata")).toHaveCount(0);

    await page.evaluate(({ lat, lng }) => (window as unknown as { __gpsLlega: (a: number, b: number) => void }).__gpsLlega(lat, lng), LA_PLATA);
    await expect(page.getByRole("heading", { name: /cerca tuyo/ }).first()).toBeVisible();
    await expect(tarjetas).toHaveCount(1);
    await expect(tarjetas.first()).toContainText("Bar La Plata");
    await expect(punto(page)).toHaveCount(1);
    await marcadoresAdentro(page);
  });
});
