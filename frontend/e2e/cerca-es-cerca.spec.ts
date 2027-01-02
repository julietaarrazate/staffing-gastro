import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * «Cerca» es cerca de verdad (prueba de punta a punta, 2026-11).
 *
 * El feed traía los 50 turnos más nuevos de todo el país y la pantalla sólo
 * los ordenaba: en «Cerca tuyo» aparecía uno de otra provincia. El servidor
 * ahora acota el feed a la zona del perfil (`backend/tests/test_cerca_es_cerca.py`);
 * acá se prueba la parte de la pantalla:
 *
 * - el Inicio no muestra nada más lejos que el radio, tampoco si la
 *   respuesta lo trae ni si el origen es "Estoy acá";
 * - Buscar pide todo el mercado (`scope=all`): es la pantalla para mirar
 *   otras zonas;
 * - la búsqueda del asistente mide desde la zona que la persona pidió;
 * - la ubicación del momento ("Estoy acá") no viaja al servidor.
 */

const PALERMO: [number, number] = [-34.5875, -58.4257];
const RETIRO: [number, number] = [-34.5924, -58.3746];
const CORDOBA: [number, number] = [-31.4201, -64.1888]; // a ~650 km de Palermo

const WORKER = {
  id: "user-1",
  email: "cerca@staffya.com",
  full_name: "Trabajadora",
  role: "worker",
  status: "activo",
  is_active: true,
  is_verified: true,
};

const PROFILE = {
  id: "p1",
  user_id: "user-1",
  photo_url: null,
  city: "Palermo, CABA",
  latitude: PALERMO[0],
  longitude: PALERMO[1],
  skills: ["mozo"],
  years_experience: 2,
  is_available: true,
  rating: "0",
  events_completed: 0,
  punctuality_rate: "0",
  cancellations: 0,
  no_shows: 0,
  badges: [],
  level: "bronce",
  created_at: null,
};

function shift(id: string, city: string, [lat, lng]: [number, number], urgent = false) {
  return {
    id,
    company_id: `c-${id}`,
    position: "mozo",
    quantity: 1,
    start_at: "2026-12-10T20:00:00-03:00",
    end_at: "2026-12-10T23:00:00-03:00",
    pay_amount: "50000",
    currency: "ARS",
    tips: false,
    meal: false,
    dress_code: null,
    urgent,
    address: null,
    city,
    latitude: lat,
    longitude: lng,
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
    created_at: "2026-11-01T12:00:00-03:00",
    company_name: `Bar ${city}`,
    company_logo_url: null,
  };
}

/** Sesión de trabajadora con zona en Palermo y el feed que se le pase.
 *  Devuelve la lista de pedidos al feed, para mirar qué se le mandó. */
async function setup(page: Page, feed: ReturnType<typeof shift>[]): Promise<URL[]> {
  await skipSplash(page);
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(WORKER) })
  );
  await page.route("**/api/v1/workers/me/profile", (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(PROFILE) })
  );
  await page.route("**/api/v1/applications/mine*", (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: "[]" })
  );
  const feedRequests: URL[] = [];
  await page.route("**/api/v1/shifts/feed**", (r) => {
    feedRequests.push(new URL(r.request().url()));
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(feed) });
  });
  return feedRequests;
}

test("el Inicio no muestra en «Cerca tuyo» un turno de otra provincia", async ({ page }) => {
  // El de Córdoba es urgente y viene primero: sin el corte por radio sería
  // el "Recomendado" de alguien que está en Palermo.
  const feedRequests = await setup(page, [
    shift("s-cordoba", "Córdoba", CORDOBA, true),
    shift("s-palermo", "Palermo", PALERMO),
    shift("s-retiro", "Retiro", RETIRO),
  ]);

  await page.goto("/feed");

  await expect(page.getByTestId("feed-hero-card")).toContainText("Palermo");
  await expect(page.getByTestId("feed-nearby-card")).toHaveCount(1);
  await expect(page.getByTestId("feed-nearby-card")).toContainText("Retiro");
  await expect(page.getByText("Bar Córdoba")).toHaveCount(0);
  await expect(page.getByText("Recorré los 2 turnos")).toBeVisible();

  // El Inicio pide el feed de siempre: el servidor lo acota a la zona del perfil.
  expect(feedRequests.map((u) => u.search)).toEqual([""]);
});

test("con «Estoy acá» lejos de mi zona, el Inicio no llama cercano a lo que no lo es", async ({
  page,
  context,
}) => {
  // La respuesta trae lo que está cerca de la zona del perfil (Palermo)...
  const feedRequests = await setup(page, [shift("s-palermo", "Palermo", PALERMO)]);
  // ...pero la persona está en Córdoba.
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: CORDOBA[0], longitude: CORDOBA[1] });

  await page.goto("/feed");
  await expect(page.getByTestId("feed-hero-card")).toContainText("Palermo");

  await page.getByRole("button", { name: "Estoy acá" }).click();
  await expect(page.getByText("donde estás ahora", { exact: true })).toBeVisible();

  // Ya no se ofrece como cercano un turno que queda a 650 km, y la pantalla
  // dice dónde mirar en vez de dar a entender que no hay nada en ningún lado.
  await expect(page.getByTestId("feed-hero-card")).toHaveCount(0);
  await expect(page.getByText("No hay turnos cerca de donde estás ahora")).toBeVisible();

  // La ubicación del momento no sale del dispositivo: ningún pedido al feed
  // llevó coordenadas.
  expect(feedRequests.length).toBeGreaterThan(0);
  for (const url of feedRequests) {
    expect(url.searchParams.has("latitude")).toBe(false);
    expect(url.searchParams.has("longitude")).toBe(false);
  }

  await page.getByRole("button", { name: "Ver todos en Buscar" }).click();
  await expect(page).toHaveURL(/\/buscar$/);

  // De vuelta en mi zona, el turno de Palermo sigue ahí.
  await page.goto("/feed");
  await page.getByRole("button", { name: "Volver a mi zona" }).click();
  await expect(page.getByTestId("feed-hero-card")).toContainText("Palermo");
});

test("Buscar pide todo el mercado y muestra también lo que queda lejos", async ({ page }) => {
  const feedRequests = await setup(page, [
    shift("s-cordoba", "Córdoba", CORDOBA),
    shift("s-palermo", "Palermo", PALERMO),
  ]);

  await page.goto("/buscar");

  const cards = page.getByTestId("buscar-card");
  await expect(cards).toHaveCount(2);
  // Ordenado por distancia desde la zona del perfil: primero lo de acá.
  await expect(cards.nth(0)).toContainText("Bar Palermo");
  await expect(cards.nth(1)).toContainText("Bar Córdoba");

  expect(feedRequests.length).toBeGreaterThan(0);
  for (const url of feedRequests) {
    expect(url.searchParams.get("scope")).toBe("all");
  }
});

test("la búsqueda del asistente mide «cerca» desde la zona que se pidió", async ({ page }) => {
  // Perfil en Palermo, búsqueda "turnos de mozo en Córdoba".
  const feedRequests = await setup(page, [
    shift("s-cordoba", "Córdoba", CORDOBA),
    shift("s-palermo", "Palermo", PALERMO),
  ]);

  await page.goto(
    `/feed?positions=mozo&zoneLat=${CORDOBA[0]}&zoneLng=${CORDOBA[1]}&zoneName=C%C3%B3rdoba`
  );

  await expect(page.getByText("Turnos que buscaste en")).toBeVisible();
  await expect(page.getByTestId("feed-hero-card")).toContainText("Córdoba");
  // El de Palermo queda a 650 km de la zona pedida: no es de esta búsqueda.
  await expect(page.getByText("Bar Palermo")).toHaveCount(0);

  expect(feedRequests).toHaveLength(1);
  const params = feedRequests[0].searchParams;
  expect(params.get("scope")).toBe("all");
  expect(Number(params.get("latitude"))).toBeCloseTo(CORDOBA[0], 4);
  expect(Number(params.get("longitude"))).toBeCloseTo(CORDOBA[1], 4);
  expect(params.getAll("positions")).toEqual(["mozo"]);
});

// --- El Mapa ----------------------------------------------------------------
//
// El Mapa mide desde el GPS del teléfono, pero la respuesta trae los turnos
// cercanos a la zona del PERFIL (o, si el perfil no tiene zona, los más
// nuevos del país). Sin el corte de la pantalla, alguien con el perfil en
// Palermo y parado en Córdoba leía «2 turnos cerca tuyo» con tarjetas a más
// de 640 km.

test("el Mapa no llama «cerca tuyo» a los turnos que quedan lejos de donde estoy", async ({
  page,
  context,
}) => {
  // La respuesta trae lo que está cerca de la zona del perfil (Palermo)...
  const feedRequests = await setup(page, [
    shift("s-palermo", "Palermo", PALERMO),
    shift("s-retiro", "Retiro", RETIRO),
  ]);
  // ...pero la persona está en Córdoba.
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: CORDOBA[0], longitude: CORDOBA[1] });

  await page.goto("/map");

  // Dice dónde mirar, en vez de ofrecer como cercano lo que queda a 640 km.
  const empty = page.getByText("No hay turnos cerca de donde estás ahora").filter({ visible: true });
  await expect(empty).toBeVisible();
  await expect(page.getByText("Bar Palermo").filter({ visible: true })).toHaveCount(0);
  await expect(page.getByText("Bar Retiro").filter({ visible: true })).toHaveCount(0);
  await expect(page.getByText("2 turnos cerca tuyo")).toHaveCount(0);

  // El GPS del mapa no sale del dispositivo: el pedido al feed es el de siempre.
  expect(feedRequests.length).toBeGreaterThan(0);
  for (const url of feedRequests) expect(url.search).toBe("");

  await page.getByRole("button", { name: "Ver todos en Buscar" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/buscar$/);
});

test("el Mapa muestra sólo los turnos que quedan cerca de donde estoy", async ({
  page,
  context,
}) => {
  // Lo que recibe alguien sin zona en el perfil: los más nuevos del país.
  await setup(page, [
    shift("s-cordoba", "Córdoba", CORDOBA, true),
    shift("s-palermo", "Palermo", PALERMO),
    shift("s-retiro", "Retiro", RETIRO),
  ]);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: PALERMO[0], longitude: PALERMO[1] });

  await page.goto("/map");

  await expect(page.getByText("2 turnos cerca tuyo").filter({ visible: true })).toBeVisible();
  await expect(page.getByText("Bar Palermo").filter({ visible: true })).toBeVisible();
  await expect(page.getByText("Bar Córdoba")).toHaveCount(0);
});

/** El permiso de avisos del navegador, fijo para la prueba, y si este
 * dispositivo ya tiene la suscripción (con permiso pero sin suscripción pasa
 * si la persona los apagó desde su perfil). */
async function permisoDeAvisos(page: Page, permiso: NotificationPermission, suscripto = permiso === "granted") {
  await page.addInitScript(
    ([valor, conSuscripcion]) => {
      Object.defineProperty(Notification, "permission", { configurable: true, get: () => valor });
      const sw = navigator.serviceWorker;
      sw.getRegistration = async () =>
        ({ pushManager: { getSubscription: async () => (conSuscripcion ? {} : null) } }) as never;
    },
    [permiso, suscripto] as const
  );
}

test("Inicio vacío porque no hay turnos en la zona: lo dice y manda a Buscar", async ({ page }) => {
  await permisoDeAvisos(page, "granted");
  await setup(page, []);

  await page.goto("/feed");

  await expect(page.getByText("Todavía no hay turnos cerca de tu zona")).toBeVisible();
  await expect(page.getByText("Aparecen en tiempo real y te avisamos cuando salga uno.")).toBeVisible();
  await expect(page.getByText("No hay más turnos cerca")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Actualizar" })).toBeVisible();

  await page.getByRole("button", { name: "Ver todos en Buscar" }).click();
  await expect(page).toHaveURL(/\/buscar$/);
});

test("Inicio vacío sin avisos activos: no promete avisar y ofrece activarlos", async ({ page }) => {
  await permisoDeAvisos(page, "default");
  await setup(page, []);

  await page.goto("/feed");

  await expect(page.getByText("Todavía no hay turnos cerca de tu zona")).toBeVisible();
  await expect(page.getByText(/Activá los avisos y te escribimos cuando salga uno/)).toBeVisible();
  await expect(page.getByText("Aparecen en tiempo real y te avisamos cuando salga uno.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Activar avisos" })).toBeVisible();
});

test("Inicio vacío con permiso pero sin suscripción: no promete avisar y ofrece activarlos", async ({ page }) => {
  await permisoDeAvisos(page, "granted", false);
  await setup(page, []);

  await page.goto("/feed");

  await expect(page.getByText(/Activá los avisos y te escribimos cuando salga uno/)).toBeVisible();
  await expect(page.getByText("Aparecen en tiempo real y te avisamos cuando salga uno.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Activar avisos" })).toBeVisible();
});

test("Activar avisos que no se pueden activar: lo dice y deja el botón para reintentar", async ({ page }) => {
  await permisoDeAvisos(page, "granted", false);
  await setup(page, []);
  // El servidor no tiene la clave de los avisos: la suscripción no se hace.
  await page.route("**/api/v1/push/public-key", (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ vapid_public_key: null }) })
  );

  await page.goto("/feed");
  await page.getByRole("button", { name: "Activar avisos" }).click();

  await expect(page.getByText("No pudimos activar los avisos. Probá de nuevo en un rato.")).toBeVisible();
  await expect(page.getByText("Aparecen en tiempo real y te avisamos cuando salga uno.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Activar avisos" })).toBeVisible();
});

test("Activar avisos y cerrar el diálogo del navegador sin elegir: no es un error", async ({ page }) => {
  await permisoDeAvisos(page, "default");
  await page.addInitScript(() => {
    Notification.requestPermission = async () => "default";
  });
  await setup(page, []);

  await page.goto("/feed");
  await page.getByRole("button", { name: "Activar avisos" }).click();

  // Vuelve a estar disponible para cuando quiera, sin aviso de error.
  await expect(page.getByRole("button", { name: "Activar avisos" })).toBeEnabled();
  await expect(page.getByText("No pudimos activar los avisos. Probá de nuevo en un rato.")).toHaveCount(0);
});

test("Inicio vacío con un cartel arriba y sin avisos activos: el único botón es activarlos", async ({ page }) => {
  await permisoDeAvisos(page, "default");
  await setup(page, []);
  // Falta verificar la identidad: el cartel se lleva el acento de la pantalla.
  await page.route("**/api/v1/workers/me/profile", (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ...PROFILE, verificacion_requerida: true, identidad_verificada: false, verificacion_en_revision: false }),
    })
  );

  await page.goto("/feed");

  await expect(page.getByTestId("falta-verificar-inicio")).toBeVisible();
  await expect(page.getByText(/Activá los avisos y te escribimos cuando salga uno/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Activar avisos" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ver todos en Buscar" })).toHaveCount(0);
});

test("Inicio vacío con los avisos bloqueados: no promete avisar ni ofrece un botón que no anda", async ({ page }) => {
  await permisoDeAvisos(page, "denied");
  await setup(page, []);

  await page.goto("/feed");

  await expect(page.getByText("Todavía no hay turnos cerca de tu zona")).toBeVisible();
  await expect(page.getByText(/te avisamos cuando salga uno|te escribimos cuando salga uno/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Activar avisos" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Actualizar" })).toBeVisible();
});

test("Inicio vacío porque ya vio todo: queda el texto de siempre y también ofrece Buscar", async ({ page }) => {
  await setup(page, [shift("s-palermo", "Palermo", PALERMO)]);
  // Ya se postuló al único turno que trajo el servidor: lo vio, no «no hay».
  await page.route("**/api/v1/applications/mine*", (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([{ id: "a1", shift_id: "s-palermo", status: "pendiente" }]),
    })
  );

  await page.goto("/feed");

  await expect(page.getByText("No hay más turnos cerca")).toBeVisible();
  await expect(page.getByText("Todavía no hay turnos cerca de tu zona")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Actualizar" })).toBeVisible();

  await page.getByRole("button", { name: "Ver todos en Buscar" }).click();
  await expect(page).toHaveURL(/\/buscar$/);
});

// --- «Disponible ahora» mueve también el Inicio (ADR-0043) -------------------

/** El estado de «Disponible ahora» que devuelve el servidor a su dueña. */
async function disponibleAhora(page: Page, en: [number, number] | null) {
  await page.route("**/api/v1/workers/me/available-now", (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        en
          ? {
              active: true,
              until: new Date(Date.now() + 3 * 3600_000).toISOString(),
              latitude: en[0],
              longitude: en[1],
            }
          : { active: false, until: null, latitude: null, longitude: null }
      ),
    })
  );
}

test("con «Disponible ahora» prendido, el Inicio mide desde donde está la persona y lo dice", async ({ page }) => {
  // Vive en Palermo, hoy está en Córdoba: el servidor ya le manda lo de allá.
  const feedRequests = await setup(page, [shift("s-cordoba", "Córdoba", CORDOBA)]);
  await disponibleAhora(page, CORDOBA);

  await page.goto("/feed");

  // El corte de la pantalla no lo saca: mide desde la misma posición que el servidor.
  await expect(page.getByTestId("feed-hero-card")).toContainText("Córdoba");
  await expect(page.getByText("donde estás ahora", { exact: true })).toBeVisible();
  const estado = page.getByTestId("ubicacion-disponible-ahora");
  await expect(estado).toContainText(/Disponible ahora hasta las \d{2}:\d{2}/);
  await expect(estado).toHaveAttribute("href", "/profile");
  await expect(page.getByTestId("inicio-disponible-ahora")).toContainText("los comercios de la zona te ven cerca. Se apaga solo");
  // Un solo interruptor: con esto prendido no se ofrece además «Estoy acá».
  await expect(page.getByRole("button", { name: "Estoy acá" })).toHaveCount(0);

  // La posición no viaja en el pedido del feed: el servidor usa la que ya tiene.
  expect(feedRequests.length).toBeGreaterThan(0);
  for (const url of feedRequests) {
    expect(url.searchParams.has("latitude")).toBe(false);
    expect(url.searchParams.has("longitude")).toBe(false);
  }
});

test("con «Disponible ahora» apagado, el Inicio mide desde la zona y explica para qué sirve prenderlo", async ({ page }) => {
  await setup(page, [shift("s-cordoba", "Córdoba", CORDOBA, true), shift("s-palermo", "Palermo", PALERMO)]);
  await disponibleAhora(page, null);

  await page.goto("/feed");

  await expect(page.getByTestId("feed-hero-card")).toContainText("Palermo");
  await expect(page.getByText("Bar Córdoba")).toHaveCount(0);
  const ayuda = page.getByTestId("inicio-disponible-ahora");
  await expect(ayuda).toContainText("ves los turnos de donde estás; los comercios de la zona te ven cerca");
  await expect(ayuda.getByRole("link", { name: "Disponible ahora" })).toHaveAttribute("href", "/profile");
  await expect(page.getByTestId("ubicacion-disponible-ahora")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Estoy acá" })).toBeVisible();
});

test("con «Disponible ahora» prendido y nada cerca, el vacío dice desde dónde se midió", async ({ page }) => {
  await setup(page, []);
  await disponibleAhora(page, CORDOBA);

  await page.goto("/feed");

  await expect(page.getByText("No hay turnos cerca de donde estás ahora")).toBeVisible();
  await expect(page.getByText(/Con «Disponible ahora» prendido medimos desde donde estás/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Ver todos en Buscar" })).toBeVisible();
});
