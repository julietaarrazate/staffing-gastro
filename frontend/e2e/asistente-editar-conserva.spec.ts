import { test, expect, type Page } from "@playwright/test";
import {
  blockExternalHosts,
  enDias,
  injectSession,
  isoEnDias,
  mockEmptyNotifications,
  setTheme,
  skipSplash,
} from "./mocks";

/**
 * Caso real del 2026-12-20 (Julieta, comercio, por voz): «Necesito un mozo
 * para hoy son 6 horas pago $70,000 a partir de las 8 de la noche». El
 * chequeo previo mostraba el Día y el Desde como «Falta completar» aunque el
 * inicio estaba cargado, el recuadro listaba otra cosa, y desde «Editar» la
 * flecha de volver llevaba al primer paso. Ahora: lo cargado se ve, el
 * recuadro sale de los mismos renglones, y «Editar» vuelve al chequeo con
 * todo lo cargado (por la flecha o por «Volver al chequeo»).
 */
const EMPLOYER = {
  id: "user-1",
  email: "comercio@oido.test",
  full_name: "Mi comercio",
  role: "employer",
  status: "activo",
  is_active: true,
  is_verified: true,
};
const CON_DIRECCION = {
  id: "c1",
  name: "Bar La Esquina",
  category: "bar",
  description: null,
  address: "Gorriti 5000",
  city: "Palermo",
  latitude: -34.58,
  longitude: -58.43,
  logo_url: null,
  cover_photo_url: null,
};
// La cuenta de «Explorar sin cuenta» en producción: sin dirección ni coordenadas.
const SIN_DIRECCION = { ...CON_DIRECCION, name: "Mi comercio", address: null, city: null, latitude: null, longitude: null };
const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});
const CAPTURAS = process.env.ASIS_CAPTURAS;

async function comercio(page: Page, local: unknown, tema: "light" | "dark" = "light") {
  await setTheme(page, tema);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (route) =>
    route.fulfill(json(route.request().method() === "GET" ? [] : {}))
  );
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) => route.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/companies/me/profile", (route) => route.fulfill(json(local)));
  await page.route("**/api/v1/assistant/quota", (route) =>
    route.fulfill(json({ remaining_today: 60, daily_limit: 60 }))
  );
}

/** Lo que devolvía el servidor antes del arreglo: inicio sin fin ni pago. */
const A_MEDIAS = {
  intent: "crear_turno",
  message: null,
  position: "mozo",
  start_at: isoEnDias(1, "20:00"),
  end_at: null,
  pay_amount: null,
  urgent: true,
  meal: false,
  tips: false,
  dress_code: null,
  event_positions: null,
  missing: ["a qué hora termina", "cuánto pagás"],
  assumptions: [],
  remaining_today: 59,
};

async function pedir(page: Page, body: Record<string, unknown>) {
  await page.route("**/api/v1/assistant/query", (route) => route.fulfill(json(body)));
  await page.goto("/assistant");
  await page
    .getByPlaceholder("Ej: necesito un mozo el sábado a la noche, se paga 45000")
    .fill("Necesito un mozo para hoy son 6 horas pago $70,000 a partir de las 8 de la noche");
  await page.getByRole("button", { name: "Enviar" }).click();
}

const chequeo = (page: Page) => page.getByTestId("pre-chequeo");
/** «Editar» pasa por la guarda de doble toque (un segundo tras cambiar de
 *  paso): se reintenta hasta que lleve al paso. */
async function editar(page: Page, dato: string, paso: number) {
  await expect(async () => {
    await page.getByRole("button", { name: `Editar ${dato}` }).click({ timeout: 1000 });
    await expect(page).toHaveURL(new RegExp(`paso=${paso}`), { timeout: 500 });
  }).toPass();
}
const renglon = (page: Page, etiqueta: string) =>
  chequeo(page).locator("dl > div").filter({ has: page.locator("dt", { hasText: new RegExp(`^${etiqueta}$`) }) });

test("lo cargado se ve, el recuadro coincide, y «Editar» vuelve al chequeo sin perder nada", async ({ page }) => {
  await comercio(page, CON_DIRECCION);
  await pedir(page, A_MEDIAS);

  await expect(chequeo(page)).toBeVisible();
  // El inicio cargado se ve, aunque falte el fin.
  await expect(renglon(page, "Desde")).toContainText("20:00");
  await expect(renglon(page, "Día")).not.toContainText("Falta completar");
  await expect(renglon(page, "Hasta")).toContainText("Falta completar");
  await expect(renglon(page, "Pago")).toContainText("Falta completar");
  // Una sola fuente: lo que dice «Falta completar» es lo que lista el recuadro.
  await expect(page.getByTestId("pre-chequeo-faltan").getByRole("listitem")).toHaveText([
    "Cuándo termina",
    "El pago",
  ]);
  await expect(renglon(page, "Dónde")).toContainText("Gorriti 5000");

  // «Editar» y la flecha de volver: al chequeo, no al primer paso.
  await editar(page, "hasta", 1);
  await expect(page).toHaveURL(/paso=1/);
  await page.getByRole("button", { name: "Atrás" }).click();
  await expect(page).toHaveURL(/paso=3/);
  await expect(renglon(page, "Desde")).toContainText("20:00");
  await expect(renglon(page, "Puesto")).toContainText("Mozo/a");

  // «Volver al chequeo» anda aunque el paso quede a medias.
  await editar(page, "hasta", 1);
  await expect(page.getByTestId("motivo-continuar")).toHaveText("Elegí cuándo termina el turno.");
  await page.locator("[data-pie]").getByRole("button", { name: "Volver al chequeo" }).click();
  await expect(chequeo(page)).toBeVisible();

  // Completar el fin y el pago desde el chequeo.
  await editar(page, "hasta", 1);
  await page.getByLabel("Fin").fill(enDias(2, "02:00"));
  await page.locator("[data-pie]").getByRole("button", { name: "Volver al chequeo" }).click();
  await expect(renglon(page, "Hasta")).toContainText("02:00 del día siguiente");
  await expect(page.getByTestId("pre-chequeo-faltan").getByRole("listitem")).toHaveText(["El pago"]);

  await editar(page, "pago", 2);
  await page.getByPlaceholder("48.000").fill("70000");
  await page.locator("[data-pie]").getByRole("button", { name: "Volver al chequeo" }).click();
  await expect(renglon(page, "Pago")).toContainText("$70.000");
  await expect(renglon(page, "Desde")).toContainText("20:00");
  await expect(page.getByTestId("pre-chequeo-faltan")).toHaveCount(0);
  await expect(page.getByRole("switch", { name: "Está todo bien" })).toBeEnabled();
});

test("el local sin dirección lo dice y pide la zona; con dirección la usa", async ({ page }) => {
  await comercio(page, SIN_DIRECCION);
  await pedir(page, A_MEDIAS);
  await expect(chequeo(page)).toBeVisible();
  const aviso = page.getByTestId("local-sin-direccion");
  await expect(aviso).toContainText("Tu local no tiene la dirección cargada");
  await expect(aviso.getByRole("link", { name: "cargala en tu perfil" })).toHaveAttribute("href", "/profile/edit");
  await expect(renglon(page, "Dónde")).toContainText("Falta completar");
  await expect(page.getByTestId("pre-chequeo-faltan").getByRole("listitem")).toContainText(["La zona"]);
});

test("el local con dirección pero sin ubicar lo dice así, no como dirección faltante", async ({ page }) => {
  await comercio(page, { ...SIN_DIRECCION, address: "Gorriti 5000", city: "Palermo" });
  await pedir(page, A_MEDIAS);
  await expect(chequeo(page)).toBeVisible();
  const aviso = page.getByTestId("local-sin-direccion");
  await expect(aviso).toContainText("No pudimos ubicar la dirección de tu local (Gorriti 5000)");
  await expect(aviso).not.toContainText("no tiene la dirección cargada");
  await expect(aviso.getByRole("link", { name: "revisala en tu perfil" })).toHaveAttribute("href", "/profile/edit");
});

for (const tema of ["light", "dark"] as const) {
  test(`capturas del chequeo completo y del local sin dirección (${tema})`, async ({ page }) => {
    test.skip(!CAPTURAS, "sólo cuando se piden capturas (ASIS_CAPTURAS)");
    await comercio(page, CON_DIRECCION, tema);
    // Lo que devuelve ahora el servidor para el pedido de Julieta.
    await pedir(page, {
      ...A_MEDIAS,
      end_at: isoEnDias(2, "02:00"),
      pay_amount: "70000",
      missing: [],
      assumptions: ["Calculé el fin: 02:00 del día siguiente (6 horas)"],
    });
    await expect(chequeo(page)).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${CAPTURAS}/chequeo-completo-${tema}.png`, fullPage: true });

    await page.unrouteAll({ behavior: "ignoreErrors" });
    await comercio(page, SIN_DIRECCION, tema);
    await pedir(page, A_MEDIAS);
    await expect(chequeo(page)).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${CAPTURAS}/local-sin-direccion-${tema}.png`, fullPage: true });
  });
}
