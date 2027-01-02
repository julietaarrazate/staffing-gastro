import { test, expect } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * Mini-tour post-onboarding (`components/GuidedTour.tsx`, pedido de Julieta:
 * "falta las tooltips en onboarding para que sea más guiado"). El
 * trabajador aterriza en `/feed` la primera vez y ve 3 globos señalando el
 * mazo de turnos, dónde filtrar los urgentes (Buscar) y dónde ver sus
 * postulaciones —
 * una sola vez por navegador (`localStorage`).
 *
 * `injectSession` (ver `mocks.ts`) marca este tour como ya visto por
 * defecto para no romper el resto de los specs de `/feed` — acá se limpia
 * esa clave a propósito para ejercitar el flujo real.
 */

/**
 * Borra la marca de "tour visto" sólo en la PRIMERA carga de la pestaña.
 * `addInitScript` corre en cada navegación, incluido `page.reload()`: si
 * borrara siempre, el chequeo final ("después de recargar no vuelve a
 * aparecer") mediría una carrera entre la aserción y el montaje del tour, no
 * la persistencia — pasaba o fallaba según quién llegara primero (falló así
 * el 2026-09-22 sin ningún cambio en el tour). `sessionStorage` sobrevive al
 * reload de la misma pestaña. La persistencia en sí la prueba el `getItem`
 * de antes del reload.
 */
async function resetTourOnce(page: import("@playwright/test").Page, key: string) {
  await page.addInitScript((k) => {
    if (sessionStorage.getItem("e2e_tour_reset")) return;
    window.localStorage.removeItem(k);
    sessionStorage.setItem("e2e_tour_reset", "1");
  }, key);
}

const WORKER = {
  id: "user-1",
  email: "tour@staffya.com",
  full_name: "Trabajadora Nueva",
  role: "worker",
  status: "activo",
  is_active: true,
  is_verified: true,
};

async function mockFeed(page: import("@playwright/test").Page) {
  await page.route("**/api/v1/auth/me", (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(WORKER) })
  );
  await page.route("**/api/v1/workers/me/profile", (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "p1",
        user_id: "user-1",
        photo_url: null,
        city: "Palermo, CABA",
        latitude: null,
        longitude: null,
        skills: ["mozo"],
        years_experience: 0,
        is_available: true,
        rating: "0",
        events_completed: 0,
        punctuality_rate: "0",
        cancellations: 0,
        no_shows: 0,
        badges: [],
        level: "bronce",
        created_at: null,
      }),
    })
  );
  await page.route("**/api/v1/shifts/feed", (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        {
          id: "s1",
          company_id: "c1",
          position: "mozo",
          quantity: 1,
          start_at: "2026-08-10T20:00:00-03:00",
          end_at: "2026-08-10T23:00:00-03:00",
          pay_amount: "50000",
          currency: "ARS",
          tips: false,
          dress_code: null,
          urgent: true,
          address: null,
          city: "Palermo",
          latitude: null,
          longitude: null,
          title: null,
          description: null,
          status: "publicado",
          worker_profile_id: null,
          check_in_latitude: null,
          check_in_longitude: null,
          check_in_at: null,
          check_out_latitude: null,
          check_out_longitude: null,
          check_out_at: null,
          paid_at: null,
          created_at: "2026-07-01T12:00:00-03:00",
          company_name: "Bar Palermo",
          company_logo_url: null,
        },
      ]),
    })
  );
  await page.route("**/api/v1/applications/mine*", (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: "[]" })
  );
}

test("el tour del feed recorre mazo, Buscar y nav, y no vuelve a aparecer", async ({ page }) => {
  await skipSplash(page);
  await page.clock.setFixedTime(new Date("2026-08-12T12:00:00-03:00")); // el Panel filtra por semana (la tira de días)
  await injectSession(page);
  // Arranca desde cero: `injectSession` ya lo marcó como visto.
  await resetTourOnce(page, "staffya_tour_worker_feed");
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockFeed(page);

  await page.goto("/feed");

  await expect(page.getByText("Así se ven los turnos")).toBeVisible();
  await page.getByRole("button", { name: "Siguiente" }).click();

  await expect(page.getByText("Los urgentes se cubren rápido")).toBeVisible();
  await page.getByRole("button", { name: "Siguiente" }).click();

  await expect(page.getByText("Acá seguís tus postulaciones")).toBeVisible();
  await page.getByRole("button", { name: "Entendido" }).click();

  await expect(page.getByText("Así se ven los turnos")).not.toBeVisible();
  // El feed sigue siendo usable después de cerrar el tour (nada quedó
  // bloqueando clicks — el mismo síntoma que ya rompió `Sheet`/`Modal`
  // antes de portarlos a `document.body`).
  await page.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Buscar" }).click();
  await expect(page).toHaveURL(/\/buscar/);

  expect(await page.evaluate(() => localStorage.getItem("staffya_tour_worker_feed"))).toBe("1");

  await page.goto("/feed");
  await expect(page.getByText("Así se ven los turnos")).not.toBeVisible();
});

test("si hay que aceptar los Términos, el recorrido espera a que la persona decida", async ({ page }) => {
  await skipSplash(page);
  await page.clock.setFixedTime(new Date("2026-08-12T12:00:00-03:00"));
  await injectSession(page);
  await resetTourOnce(page, "staffya_tour_worker_feed");
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockFeed(page);
  // Después de `mockFeed`: la última ruta registrada es la que responde.
  await page.route("**/api/v1/auth/me", (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ...WORKER, terms_acceptance_required: true }),
    })
  );
  await page.route("**/api/v1/auth/terms/accept", (r) => r.fulfill({ status: 204 }));

  await page.goto("/feed");

  // Dos diálogos a la vez se tapaban: el recorrido quedaba encima de «Acepto».
  const cartel = page.getByRole("dialog", { name: "Actualizamos los Términos" });
  await expect(cartel).toBeVisible();
  await expect(page.getByText("Así se ven los turnos")).toHaveCount(0);

  await cartel.getByRole("button", { name: "Acepto" }).click();

  await expect(cartel).toHaveCount(0);
  await expect(page.getByText("Así se ven los turnos")).toBeVisible();
});

test("saltar el tour lo marca como visto sin terminar los pasos", async ({ page }) => {
  await skipSplash(page);
  await page.clock.setFixedTime(new Date("2026-08-12T12:00:00-03:00")); // el Panel filtra por semana (la tira de días)
  await injectSession(page);
  await resetTourOnce(page, "staffya_tour_worker_feed");
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockFeed(page);

  await page.goto("/feed");

  await expect(page.getByText("Así se ven los turnos")).toBeVisible();
  await page.getByRole("button", { name: "Saltar recorrido" }).click();

  await expect(page.getByText("Así se ven los turnos")).not.toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("staffya_tour_worker_feed"))).toBe("1");
});

/**
 * Mismo mini-tour, ahora del lado del comercio (`/shifts`): Julieta, sobre
 * la auditoría de onboarding — "el onboarding comercio no tiene los popups
 * que te ayudan a conocer la app como en empleado". 3 globos: publicar,
 * las pestañas por familia de estado, y buscar candidatos directo.
 */
const EMPLOYER = {
  id: "user-9",
  email: "tour.comercio@staffya.com",
  full_name: "Comercio Nuevo",
  role: "employer",
  status: "activo",
  is_active: true,
  is_verified: true,
};

async function mockEmployerPanel(page: import("@playwright/test").Page) {
  await page.route("**/api/v1/auth/me", (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(EMPLOYER) })
  );
  await page.route("**/api/v1/shifts/me", (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        {
          id: "s1",
          company_id: "c1",
          position: "mozo",
          quantity: 1,
          start_at: "2026-08-15T20:00:00-03:00",
          end_at: "2026-08-16T02:00:00-03:00",
          pay_amount: "45000",
          currency: "ARS",
          tips: false,
          meal: false,
          dress_code: null,
          urgent: false,
          address: null,
          city: "Palermo",
          latitude: null,
          longitude: null,
          title: null,
          description: null,
          status: "buscando_personal",
          worker_profile_id: null,
          check_in_latitude: null,
          check_in_longitude: null,
          check_in_at: null,
          check_out_latitude: null,
          check_out_longitude: null,
          check_out_at: null,
          paid_at: null,
          no_show_at: null,
          last_no_show_worker_profile_id: null,
          event_id: null,
          event_name: null,
          created_at: "2026-08-01T12:00:00-03:00",
          company_name: null,
          company_logo_url: null,
        },
      ]),
    })
  );
}

test("el tour del panel del comercio recorre publicar, la semana y buscar", async ({ page }) => {
  await skipSplash(page);
  await page.clock.setFixedTime(new Date("2026-08-12T12:00:00-03:00")); // el Panel filtra por semana (la tira de días)
  await injectSession(page);
  await resetTourOnce(page, "staffya_tour_employer_panel");
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockEmployerPanel(page);

  await page.goto("/shifts");

  await expect(page.getByText("Publicá tu primer turno", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Siguiente", exact: true }).click();

  await expect(page.getByText("Tu semana, día por día")).toBeVisible();
  await page.getByRole("button", { name: "Siguiente", exact: true }).click();

  await expect(page.getByText("También podés buscar vos")).toBeVisible();
  await page.getByRole("button", { name: "Entendido" }).click();

  await expect(page.getByText("Publicá tu primer turno", { exact: true })).not.toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("staffya_tour_employer_panel"))).toBe("1");

  await page.reload();
  await expect(page.getByText("Publicá tu primer turno", { exact: true })).not.toBeVisible();
});

test("en la compu cada globo señala algo que se ve: nunca queda en la esquina apuntando a nada", async ({ page }) => {
  // Lo vio Julieta el 2026-11-26: «Buscar» y «Turnos» sólo tenían ancla en la
  // barra de abajo, que en la compu no se muestra; el globo caía arriba a la
  // izquierda con el hueco en (0, 0).
  await page.setViewportSize({ width: 1280, height: 800 });
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockFeed(page);
  await resetTourOnce(page, "staffya_tour_worker_feed");
  await page.goto("/feed");

  const globo = page.getByRole("dialog");
  const hueco = page.locator(".recorrido-hueco");
  let pasos = 0;
  for (;;) {
    await expect(globo).toBeVisible();
    await page.waitForTimeout(400); // el hueco se desliza 300 ms hasta su lugar
    const caja = await hueco.boundingBox();
    // El hueco rodea un elemento real: tiene tamaño (más que su margen) y no
    // está pegado al origen de la pantalla.
    expect(caja!.width).toBeGreaterThan(30);
    expect(caja!.height).toBeGreaterThan(30);
    expect(caja!.x + caja!.y).toBeGreaterThan(20);
    pasos += 1;
    const boton = globo.getByRole("button", { name: /Siguiente|Entendido/ });
    const ultimo = (await boton.innerText()) === "Entendido";
    await boton.click();
    if (ultimo) break;
  }
  expect(pasos).toBeGreaterThanOrEqual(2);
  await expect(globo).toHaveCount(0);
});
