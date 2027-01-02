// Micrófono y avisos en teléfonos reales (Julieta, 2026-12-20): cada estado de
// lib/capacidades.ts se fuerza con stubs de window/navigator y se verifica que
// la pantalla explique en vez de mostrar un botón que no va a andar.
import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";
import { mockLocales } from "./turno-pasos";

const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

const COMERCIO = { id: "user-1", email: "comercio@oido.test", full_name: "Bar La Esquina", role: "employer", status: "activo", is_active: true, is_verified: true };
const TRABAJADOR = { id: "user-2", email: "trabajador@oido.test", full_name: "Ana Pérez", role: "worker", status: "activo", is_active: true, is_verified: true };

async function base(page: Page, usuario: typeof COMERCIO, theme: "light" | "dark") {
  await setTheme(page, theme);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(usuario)));
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json({ id: "c1", name: "Bar La Esquina" })));
  await page.route("**/api/v1/assistant/quota", (r) => r.fulfill(json({ remaining_today: 500, daily_limit: 500 })));
  await page.route("**/api/v1/assistant/worker-quota", (r) => r.fulfill(json({ remaining_today: 500, daily_limit: 500 })));
  await page.route("**/api/v1/push/public-key", (r) => r.fulfill(json({ vapid_public_key: "x" })));
}

const dictadoDeMentira = (page: Page) =>
  page.addInitScript(() => {
    class Falso {
      start() {}
      stop() {}
    }
    Object.assign(window, { webkitSpeechRecognition: Falso, SpeechRecognition: Falso });
  });

const sinDictado = (page: Page) =>
  page.addInitScript(() => {
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  });

const microfonoBloqueado = (page: Page) =>
  page.addInitScript(() => {
    navigator.permissions.query = (async () => ({ state: "denied", addEventListener() {}, removeEventListener() {} })) as never;
  });

const sinInternet = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(navigator, "onLine", { get: () => false, configurable: true });
  });

const avisos = (page: Page, permiso: "default" | "denied") =>
  page.addInitScript((valor) => {
    Object.defineProperty(Notification, "permission", { get: () => valor, configurable: true });
    if (!("PushManager" in window)) Object.assign(window, { PushManager: class {} });
  }, permiso);

const sinPush = (page: Page) =>
  page.addInitScript(() => {
    delete (window as unknown as Record<string, unknown>).PushManager;
  });

const MIC = { name: /Dictar por voz/ };

for (const [ancho, alto] of [
  [390, 844],
  [1280, 800],
] as const) {
  for (const theme of ["light", "dark"] as const) {
    const marco = `${ancho}px ${theme}`;

    test.describe(`capacidades ${marco}`, () => {
      test.use({ viewport: { width: ancho, height: alto } });

      test(`asistente del comercio: sin dictado explica y no hay botón (${marco})`, async ({ page }) => {
        await sinDictado(page);
        await base(page, COMERCIO, theme);
        await page.goto("/assistant");
        await expect(page.getByTestId("dictado-sin-soporte")).toHaveText("Tu navegador no permite dictar; escribilo o probá con Chrome.");
        await expect(page.getByRole("button", MIC)).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Enviar" })).toBeVisible();
        await page.screenshot({ path: test.info().outputPath(`mic-sin-soporte-${ancho}-${theme}.png`) });
      });

      test(`asistente del trabajador: micrófono bloqueado dice cómo habilitarlo (${marco})`, async ({ page }) => {
        await dictadoDeMentira(page);
        await microfonoBloqueado(page);
        await base(page, TRABAJADOR, theme);
        await page.goto("/assistant");
        const aviso = page.getByTestId("dictado-error");
        await expect(aviso).toContainText("No tenemos permiso para usar el micrófono");
        await expect(aviso).toContainText("candado");
        await expect(page.getByRole("button", MIC)).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath(`mic-denegado-${ancho}-${theme}.png`) });
      });

      test(`publicar turno: sin internet no ofrece dictar y lo dice (${marco})`, async ({ page }) => {
        await dictadoDeMentira(page);
        await sinInternet(page);
        await base(page, COMERCIO, theme);
        await page.route("**/api/v1/companies/me**", (r) => r.fulfill(json({ id: "c1", name: "Bar La Esquina" })));
        await mockLocales(page);
        await page.goto("/shifts/new");
        await page.locator("#turno-palabras button").click();
        const aviso = page.getByTestId("dictado-sin-conexion");
        await expect(aviso).toContainText("Sin internet no se puede dictar");
        await expect(page.getByRole("button", MIC)).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath(`mic-sin-conexion-${ancho}-${theme}.png`) });
      });

      test(`ajustes: avisos bloqueados explican y no hay interruptor (${marco})`, async ({ page }) => {
        await avisos(page, "denied");
        await base(page, TRABAJADOR, theme);
        await page.goto("/profile/settings");
        await expect(page.getByText("Bloqueadas", { exact: true })).toBeVisible();
        await expect(page.getByTestId("avisos-como-habilitarlo")).toContainText("Bloqueaste las notificaciones de Oído");
        await expect(page.getByRole("button", { name: /Avisos en el teléfono/ })).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath(`avisos-bloqueados-${ancho}-${theme}.png`) });
      });

      test(`ajustes: avisos sin internet explican y no hay interruptor (${marco})`, async ({ page }) => {
        await avisos(page, "default");
        await sinInternet(page);
        await base(page, TRABAJADOR, theme);
        await page.goto("/profile/settings");
        await expect(page.getByText("Sin conexión", { exact: true })).toBeVisible();
        await expect(page.getByTestId("avisos-como-habilitarlo")).toContainText("Sin internet no se pueden activar los avisos");
        await expect(page.getByRole("button", { name: /Avisos en el teléfono/ })).toHaveCount(0);
      });

      test(`ajustes: compu sin avisos no muestra la fila (${marco})`, async ({ page }) => {
        await sinPush(page);
        await base(page, TRABAJADOR, theme);
        await page.goto("/profile/settings");
        await expect(page.getByRole("heading", { name: /Ajustes/ }).first()).toBeVisible();
        await expect(page.getByText("Avisos en el teléfono")).toHaveCount(0);
      });
    });
  }
}

test.describe("iPhone", () => {
  test.use({ userAgent: IPHONE_UA, viewport: { width: 390, height: 844 } });

  for (const theme of ["light", "dark"] as const) {
    test(`ajustes: sin instalar la app explica Compartir → Agregar a inicio (${theme})`, async ({ page }) => {
      await sinPush(page);
      await base(page, TRABAJADOR, theme);
      await page.goto("/profile/settings");
      await expect(page.getByText("Sin instalar", { exact: true })).toBeVisible();
      await expect(page.getByTestId("avisos-como-habilitarlo")).toContainText("Compartir");
      await expect(page.getByTestId("avisos-como-habilitarlo")).toContainText("Agregar a inicio");
      await expect(page.getByRole("button", { name: /Avisos en el teléfono/ })).toHaveCount(0);
      await page.screenshot({ path: test.info().outputPath(`avisos-iphone-${theme}.png`) });
    });
  }

  test("ajustes: iPhone con la app instalada pero iOS viejo dice que hace falta actualizar", async ({ page }) => {
    await sinPush(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "standalone", { get: () => true, configurable: true });
    });
    await base(page, TRABAJADOR, "light");
    await page.goto("/profile/settings");
    await expect(page.getByTestId("avisos-como-habilitarlo")).toContainText("iOS 16.4");
  });

  test("asistente: micrófono bloqueado en iPhone dice Ajustes del iPhone", async ({ page }) => {
    await dictadoDeMentira(page);
    await microfonoBloqueado(page);
    await base(page, TRABAJADOR, "light");
    await page.goto("/assistant");
    await expect(page.getByTestId("dictado-error")).toContainText("Ajustes del iPhone");
  });
});
