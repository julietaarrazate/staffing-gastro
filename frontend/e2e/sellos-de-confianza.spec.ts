import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications } from "./mocks";

/**
 * G5 · los sellos de confianza dicen la verdad. «Comercio verificado» en la
 * tarjeta del feed del trabajador (`OpportunityCard`, `company_verified`) y
 * «Identidad verificada» en la lista de postulantes del comercio
 * (`identidad_verificada`). El perfil del comercio se cubre en
 * `business-verification.spec.ts`.
 */

const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

const WORKER = {
  id: "user-1",
  email: "demo.mozo@staffya.com",
  full_name: "Mozo Demo",
  role: "worker",
  status: "activo",
  is_active: true,
  is_verified: true,
};

const EMPLOYER = { ...WORKER, email: "demo.comercio@staffya.com", role: "employer" };

function shift(id: string, company: string, verified: boolean) {
  return {
    id,
    company_id: `c-${id}`,
    position: "mozo",
    quantity: 1,
    start_at: "2026-12-10T20:00:00-03:00",
    end_at: "2026-12-10T23:00:00-03:00",
    pay_amount: "15000",
    currency: "ARS",
    tips: true,
    meal: false,
    dress_code: null,
    urgent: false,
    address: null,
    city: "Palermo, CABA",
    latitude: -34.58,
    longitude: -58.42,
    title: null,
    description: null,
    status: "publicado",
    worker_profile_id: null,
    event_id: null,
    event_name: null,
    created_at: "2026-11-01T12:00:00-03:00",
    company_name: company,
    company_logo_url: null,
    company_verified: verified,
  };
}

function applicant(id: string, name: string, verified: boolean) {
  return {
    application_id: `app-${id}`,
    worker_profile_id: id,
    full_name: name,
    photo_url: null,
    rating: 4.5,
    is_available: true,
    status: "pendiente",
    created_at: "2026-11-10T12:00:00-03:00",
    events_completed: 6,
    punctuality_rate: 0.9,
    years_experience: 2,
    badges: [],
    level: "bronce",
    identidad_verificada: verified,
  };
}

async function base(page: Page, session: unknown) {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(session)));
}

test("el feed muestra «Comercio verificado» sólo en el turno del comercio verificado", async ({ page }) => {
  // La grilla de `OpportunityCard` es la vista de escritorio del feed.
  await page.setViewportSize({ width: 1280, height: 900 });
  await base(page, WORKER);
  await page.route("**/api/v1/shifts/feed", (r) =>
    r.fulfill(json([shift("s1", "Bar Verificado", true), shift("s2", "Bar Común", false)]))
  );
  await page.route("**/api/v1/applications/mine*", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/saved-shifts/ids", (r) => r.fulfill(json({ shift_ids: [] })));
  await page.route("**/api/v1/workers/me/profile", (r) => r.fulfill(json({}, 404)));

  await page.goto("/feed");

  await expect(page.getByText("Bar Verificado").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Bar Común").first()).toBeVisible();
  await expect(page.getByText("Comercio verificado", { exact: true })).toHaveCount(1);
});

test("los postulantes muestran «Identidad verificada» sólo con el documento aprobado", async ({ page }) => {
  await base(page, EMPLOYER);
  await page.route("**/api/v1/shifts/shift-1", (r) =>
    r.fulfill(json({ id: "shift-1", position: "mozo", status: "publicado", start_at: "2026-12-10T20:00:00-03:00", end_at: "2026-12-10T23:00:00-03:00", pay_amount: "50000", currency: "ARS", tips: false }))
  );
  await page.route("**/api/v1/applications/shifts/shift-1", (r) =>
    r.fulfill(json([applicant("wp-1", "Lucía Verificada", true), applicant("wp-2", "Mateo Común", false)]))
  );
  await page.route("**/api/v1/shifts/shift-1/candidates", (r) => r.fulfill(json([])));

  await page.goto("/shifts/shift-1/candidates");

  await expect(page.getByText("Lucía Verificada")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Mateo Común")).toBeVisible();
  await expect(page.getByText("Identidad verificada", { exact: true })).toHaveCount(1);
});

async function feedMovil(page: Page, shifts: unknown[]) {
  await base(page, WORKER);
  await page.route("**/api/v1/shifts/feed", (r) => r.fulfill(json(shifts)));
  await page.route("**/api/v1/applications/mine*", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/saved-shifts/ids", (r) => r.fulfill(json({ shift_ids: [] })));
  await page.route("**/api/v1/workers/me/profile", (r) => r.fulfill(json({}, 404)));
  await page.goto("/feed");
  await expect(page.getByTestId("feed-hero-card")).toBeVisible({ timeout: 15_000 });
}

test("Inicio en celular: hero de comercio verificado y «Cerca tuyo» con uno verificado y otro no", async ({ page }) => {
  await feedMovil(page, [
    shift("s1", "Bar Verificado", true),
    shift("s2", "Bar Cercano Verificado", true),
    shift("s3", "Bar Común", false),
  ]);
  const hero = page.getByTestId("feed-hero-card");
  await expect(hero.getByText("Comercio verificado", { exact: true })).toHaveCount(1);
  const cerca = page.getByTestId("feed-nearby-card");
  await expect(cerca).toHaveCount(2);
  await expect(cerca.filter({ hasText: "Bar Cercano Verificado" }).getByRole("img", { name: "Comercio verificado" })).toHaveCount(1);
  await expect(cerca.filter({ hasText: "Bar Común" }).getByRole("img", { name: "Comercio verificado" })).toHaveCount(0);
});

test("Inicio en celular: hero de comercio sin verificar no lleva sello", async ({ page }) => {
  await feedMovil(page, [shift("s1", "Bar Común", false), shift("s2", "Bar Cercano Verificado", true)]);
  await expect(page.getByTestId("feed-hero-card").getByText("Comercio verificado")).toHaveCount(0);
  await expect(page.getByRole("img", { name: "Comercio verificado" })).toHaveCount(1);
});

test("postulantes con nombre largo: el sello entra a cualquier ancho, sin desborde y sin pisar «Elegir»", async ({ page }) => {
  const largo = "Maximiliano Alejandro Fernandez de la Cruz Sanchez Villa";
  await base(page, EMPLOYER);
  await page.route("**/api/v1/shifts/shift-1", (r) =>
    r.fulfill(json({ id: "shift-1", position: "mozo", status: "publicado", start_at: "2026-12-10T20:00:00-03:00", end_at: "2026-12-10T23:00:00-03:00", pay_amount: "50000", currency: "ARS", tips: false }))
  );
  await page.route("**/api/v1/applications/shifts/shift-1", (r) =>
    r.fulfill(json([applicant("wp-1", largo, true), applicant("wp-2", largo + " Dos", true)]))
  );
  await page.route("**/api/v1/shifts/shift-1/candidates", (r) => r.fulfill(json([])));

  // Con la dirección suave (2026-11-20): en la tarjeta de la destacada el
  // sello va entero, «Identidad verificada»; en las filas es el escudo solo,
  // a cualquier ancho, con el mismo nombre accesible. Uno por persona.
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/shifts/shift-1/candidates");
    await expect(page.getByText(largo, { exact: true }).first()).toBeVisible({ timeout: 15_000 });

    await expect(page.locator("[data-destacado]").getByText("Identidad verificada")).toBeVisible();
    await expect(page.getByText("Identidad verificada")).toHaveCount(1);
    const fila = page.locator("[data-fila-candidato]");
    await expect(fila).toHaveCount(1);
    await expect(fila.getByRole("img", { name: "Identidad verificada" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Identidad verificada" })).toHaveCount(1);

    const m = await page.evaluate(() => {
      const rect = (e: Element) => e.getBoundingClientRect();
      const f = document.querySelector("[data-fila-candidato]")!;
      const d = document.querySelector("[data-destacado]")!;
      return {
        scrollW: document.documentElement.scrollWidth,
        escudoRight: rect(f.querySelector('[role="img"]')!).right,
        btnLeft: rect(f.querySelector("button")!).left,
        btnRight: rect(f.querySelector("button")!).right,
        filaRight: rect(f).right,
        destacadaRight: rect(d).right,
        principalRight: rect(d.querySelector("button")!).right,
        nombreRight: rect(d.querySelector("[data-nombre-candidato]")!).right,
      };
    });
    expect(m.scrollW, `scroll horizontal a ${width}px`).toBeLessThanOrEqual(width);
    expect(m.escudoRight, `el sello no pisa «Elegir» a ${width}px`).toBeLessThanOrEqual(m.btnLeft);
    expect(m.btnRight).toBeLessThanOrEqual(m.filaRight);
    expect(m.principalRight).toBeLessThanOrEqual(m.destacadaRight);
    expect(m.nombreRight, `el nombre no se sale de la tarjeta a ${width}px`).toBeLessThanOrEqual(m.destacadaRight);
  }
});
