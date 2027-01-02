import { test, expect } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications } from "./mocks";

/**
 * Turnos guardados (pedido de Julieta: "guardar turnos ordenados por
 * fecha"): un bookmark del trabajador sobre un turno abierto, para
 * evaluarlo con calma sin postularse todavía. Cubre guardar desde el feed
 * (`OpportunityCard`) y el tab "Guardados" en `/my-shifts` (postularse o
 * sacarlo desde ahí).
 */

const WORKER_SESSION = {
  id: "user-1",
  email: "demo.mozo.palermo@staffya.com",
  full_name: "Mozo Demo",
  role: "worker",
  status: "activo",
  is_active: true,
  is_verified: true,
};

const WORKER_PROFILE = {
  id: "profile-1",
  user_id: "user-1",
  full_name: "Mozo Demo",
  photo_url: null,
  birth_date: null,
  age: null,
  city: "Palermo, CABA",
  bio: null,
  latitude: -34.5875,
  longitude: -58.4257,
  skills: ["mozo"],
  years_experience: 2,
  languages: [],
  certifications: [],
  cv_url: null,
  is_available: true,
  rating: 4.8,
  events_completed: 10,
  punctuality_rate: 0.95,
  cancellations: 0,
  badges: [],
  level: "plata",
};

function shiftFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: "shift-1",
    company_id: "company-1",
    position: "mozo",
    quantity: 1,
    start_at: "2026-07-10T20:00:00-03:00",
    end_at: "2026-07-10T23:00:00-03:00",
    pay_amount: "15000",
    currency: "ARS",
    tips: true,
    meal: false,
    dress_code: null,
    urgent: false,
    address: null,
    city: "Palermo, CABA",
    latitude: -34.5875,
    longitude: -58.4257,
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
    no_show_at: null,
    last_no_show_worker_profile_id: null,
    event_id: null,
    event_name: null,
    created_at: "2026-07-01T12:00:00-03:00",
    company_name: "Bar Demo Palermo",
    company_logo_url: null,
    company_verified: false,
    ...overrides,
  };
}

test("guardar un turno desde el feed dispara el PUT y el ícono queda marcado", async ({ page }) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);

  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(WORKER_SESSION) })
  );
  await page.route("**/api/v1/shifts/feed", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([shiftFixture()]) })
  );
  await page.route("**/api/v1/applications/mine*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
  );
  await page.route("**/api/v1/workers/me/profile", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(WORKER_PROFILE) })
  );

  let isSaved = false;
  await page.route("**/api/v1/saved-shifts/ids", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ shift_ids: isSaved ? ["shift-1"] : [] }),
    })
  );
  let putCalled = false;
  await page.route("**/api/v1/saved-shifts/shift-1", (route) => {
    if (route.request().method() === "PUT") {
      putCalled = true;
      isSaved = true;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ is_saved: true }),
      });
    }
    return route.continue();
  });

  await page.goto("/feed");

  const saveButton = page.getByRole("button", { name: "Guardar para después" }).first();
  await expect(saveButton).toBeVisible();

  const putResponse = page.waitForResponse(
    (res) => res.url().includes("/api/v1/saved-shifts/shift-1") && res.request().method() === "PUT"
  );
  await saveButton.click();
  await putResponse;

  expect(putCalled).toBe(true);
  await expect(page.getByRole("button", { name: "Quitar de guardados" }).first()).toBeVisible();
});

test("tab Guardados: lista el turno, permite postularse y sacarlo", async ({ page }) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);

  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(WORKER_SESSION) })
  );
  await page.route("**/api/v1/shifts/mine", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
  );
  await page.route("**/api/v1/applications/mine*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
  );

  let savedShifts = [shiftFixture()];
  await page.route("**/api/v1/saved-shifts", (route) => {
    if (route.request().method() !== "GET") return route.continue();
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(savedShifts),
    });
  });

  // Mis turnos filtra por semana. Unas horas antes del turno (empieza el 10 a
  // las 20): uno que ya empezó no ofrece postularse (ver la prueba de abajo).
  await page.clock.setFixedTime(new Date("2026-07-10T12:00:00-03:00"));
  await page.goto("/my-shifts");
  await page.getByRole("button", { name: /^Guardados/ }).click();
  await expect(page.getByText("Mozo/a")).toBeVisible();
  await expect(page.getByText("Bar Demo Palermo")).toBeVisible();

  // Postularse desde acá: el turno sale de guardados (DELETE fire-and-forget)
  // y queda postulado.
  let applyCalled = false;
  await page.route("**/api/v1/applications/shifts/shift-1", (route) => {
    if (route.request().method() === "POST") {
      applyCalled = true;
      return route.fulfill({ status: 201, contentType: "application/json", body: "{}" });
    }
    return route.continue();
  });
  await page.route("**/api/v1/saved-shifts/shift-1", (route) => {
    if (route.request().method() === "DELETE") {
      savedShifts = [];
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ is_saved: false }),
      });
    }
    return route.continue();
  });

  const applyResponse = page.waitForResponse(
    (res) => res.url().includes("/api/v1/applications/shifts/shift-1") && res.request().method() === "POST"
  );
  await page.getByRole("button", { name: "Postularme" }).click();
  await applyResponse;

  expect(applyCalled).toBe(true);
  await expect(page.getByText("No tenés turnos guardados")).toBeVisible();
});

/** Mis turnos con un turno guardado (el de `shiftFixture`, que empieza el
 *  10/07 a las 20:00) y el reloj donde diga la prueba. */
async function guardadosA(page: import("@playwright/test").Page, ahora: string) {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/v1/auth/me", (route) => route.fulfill(json(WORKER_SESSION)));
  await page.route("**/api/v1/shifts/mine", (route) => route.fulfill(json([])));
  await page.route("**/api/v1/applications/mine*", (route) => route.fulfill(json([])));
  await page.route("**/api/v1/saved-shifts", (route) =>
    route.request().method() === "GET" ? route.fulfill(json([shiftFixture()])) : route.continue()
  );
  await page.clock.setFixedTime(new Date(ahora));
  await page.goto("/my-shifts");
  await page.getByRole("button", { name: /^Guardados/ }).click();
  await expect(page.getByText("Bar Demo Palermo")).toBeVisible();
}

test("tab Guardados: un turno que ya empezó no ofrece postularse, pero se puede sacar", async ({ page }) => {
  let postulaciones = 0;
  await page.route("**/api/v1/applications/shifts/**", (route) => {
    postulaciones += 1;
    return route.fulfill({ status: 201, contentType: "application/json", body: "{}" });
  });
  // Seis minutos después del inicio: pasó el margen de cinco.
  await guardadosA(page, "2026-07-10T20:06:00-03:00");

  await expect(page.getByTestId("guardado-ya-empezo")).toHaveText("Ya empezó: no se puede postular");
  await expect(page.getByRole("button", { name: "Postularme" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Quitar de guardados" })).toBeVisible();
  expect(postulaciones).toBe(0);
});

test("tab Guardados: dentro de los cinco minutos del inicio todavía se puede postular", async ({ page }) => {
  await guardadosA(page, "2026-07-10T20:04:00-03:00");
  await expect(page.getByRole("button", { name: "Postularme" })).toBeVisible();
  await expect(page.getByTestId("guardado-ya-empezo")).toHaveCount(0);
});

test("tab Guardados: si el servidor dice que el turno ya empezó, se avisa con su motivo", async ({ page }) => {
  // El reloj del teléfono atrasa: la pantalla todavía ofrece el botón, y
  // decide el servidor.
  await page.route("**/api/v1/applications/shifts/**", (route) =>
    route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({
        detail: { code: "turno_ya_empezo", message: "Este turno ya empezó: ya no se puede postular." },
      }),
    })
  );
  await guardadosA(page, "2026-07-10T19:30:00-03:00");
  await page.getByRole("button", { name: "Postularme" }).click();
  await expect(page.getByText("Este turno ya empezó: ya no se puede postular.")).toBeVisible();
  // Y deja de ofrecerlo: el botón volvería con el mismo aviso.
  await expect(page.getByTestId("guardado-ya-empezo")).toBeVisible();
  await expect(page.getByRole("button", { name: "Postularme" })).toHaveCount(0);
});

test("tab Guardados: 'Quitar de guardados' saca el turno sin postularse", async ({ page }) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);

  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(WORKER_SESSION) })
  );
  await page.route("**/api/v1/shifts/mine", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
  );
  await page.route("**/api/v1/applications/mine*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
  );
  await page.route("**/api/v1/saved-shifts", (route) => {
    if (route.request().method() !== "GET") return route.continue();
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([shiftFixture()]),
    });
  });

  let deleteCalled = false;
  await page.route("**/api/v1/saved-shifts/shift-1", (route) => {
    if (route.request().method() === "DELETE") {
      deleteCalled = true;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ is_saved: false }),
      });
    }
    return route.continue();
  });

  await page.clock.setFixedTime(new Date("2026-07-12T12:00:00-03:00")); // Mis turnos filtra por semana
  await page.goto("/my-shifts");
  await page.getByRole("button", { name: /^Guardados/ }).click();
  await expect(page.getByText("Mozo/a")).toBeVisible();

  await page.getByRole("button", { name: "Quitar de guardados" }).click();

  await expect.poll(() => deleteCalled).toBe(true);
  await expect(page.getByText("No tenés turnos guardados")).toBeVisible();
});
