import { test, expect } from "@playwright/test";
import { blockExternalHosts, setTheme, skipSplash } from "./mocks";

/**
 * Recarga por versión nueva (components/ActualizadorVersion.tsx): si
 * `/version.json` dice otra versión que la del bundle, la página se recarga
 * sola, una única vez por versión.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

test("se recarga una sola vez cuando hay versión nueva", async ({ page }) => {
  await setTheme(page, "light");
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json({ detail: "no" }, 404)));
  await page.route("**/api/v1/auth/guest", (r) => r.fulfill(json({ enabled: false })));
  let pedidos = 0;
  await page.route("**/version.json*", (r) => {
    pedidos += 1;
    return r.fulfill(json({ version: "version-nueva-e2e" }));
  });
  let cargas = 0;
  // "load" sólo salta con cargas completas del documento, no con las
  // navegaciones internas del router.
  page.on("load", () => {
    cargas += 1;
  });
  await page.goto("/login");
  // 1ª carga + 1 recarga; la 2ª vez ve la marca en sessionStorage y no insiste.
  await expect.poll(() => cargas, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  await expect.poll(() => pedidos).toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(1500);
  expect(cargas).toBe(2);
});

test("no se recarga si la versión servida es la del bundle", async ({ page }) => {
  await setTheme(page, "light");
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json({ detail: "no" }, 404)));
  await page.route("**/api/v1/auth/guest", (r) => r.fulfill(json({ enabled: false })));
  const real = await (await page.request.get("/version.json")).json();
  expect(real.version).toBeTruthy();
  await page.route("**/version.json*", (r) => r.fulfill(json(real)));
  let cargas = 0;
  // "load" sólo salta con cargas completas del documento, no con las
  // navegaciones internas del router.
  page.on("load", () => {
    cargas += 1;
  });
  await page.goto("/login");
  await page.waitForTimeout(2000);
  expect(cargas).toBe(1);
});

test("con la app en uso no corta la pantalla: recarga al cambiar de pantalla", async ({ page }) => {
  await setTheme(page, "light");
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json({ detail: "no" }, 404)));
  await page.route("**/api/v1/auth/guest", (r) => r.fulfill(json({ enabled: false })));
  const real = await (await page.request.get("/version.json")).json();
  let servida = real;
  let pedidos = 0;
  // El primer pedido queda retenido hasta que la prueba lo suelta: así el
  // aviso de «volvió a primer plano» llega con un chequeo en curso (el caso
  // que antes se descartaba) sin depender de la velocidad de la máquina.
  let soltarPrimero!: () => void;
  const primeroRetenido = new Promise<void>((ok) => {
    soltarPrimero = ok;
  });
  await page.route("**/version.json*", async (r) => {
    pedidos += 1;
    const cuerpo = servida; // lo que se servía al llegar el pedido
    if (pedidos === 1) await primeroRetenido;
    return r.fulfill(json(cuerpo));
  });
  let cargas = 0;
  page.on("load", () => {
    cargas += 1;
  });
  await page.goto("/login");
  await expect.poll(() => pedidos).toBe(1);
  // Se publica una versión nueva y la app vuelve a primer plano mientras el
  // primer chequeo sigue en curso (p. ej. tras elegir una foto): ese aviso no
  // se pierde, se repite al terminar; avisa, pero no recarga.
  servida = { version: "version-nueva-e2e" };
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  soltarPrimero();
  await expect.poll(() => pedidos).toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(1000);
  expect(cargas).toBe(1);
  // Al pasar a otra pantalla, recarga una vez, ya en la pantalla nueva.
  await page.getByRole("link", { name: /recuper|olvid/i }).first().click();
  await expect.poll(() => cargas, { timeout: 15_000 }).toBe(2);
  await expect(page).toHaveURL(/\/recuperar/);
  await page.waitForTimeout(1000);
  expect(cargas).toBe(2);
});

/**
 * Pedido de Julieta, 2026-12-24: la recarga no puede llevarse lo que alguien
 * está escribiendo o eligiendo. Al volver después de un rato largo con una versión nueva
 * se recarga en el acto, salvo que haya algo escrito o elegido: ahí espera al próximo
 * cambio de pantalla.
 */
for (const hizo of ["escribió", "tocó un botón", "arrastró un pin", "nada"] as const) {
  test(`al volver tras un rato largo ${hizo === "nada" ? "recarga si no hizo nada" : `no recarga si ${hizo}`}`, async ({ page }) => {
    await page.clock.install();
    await setTheme(page, "light");
    await skipSplash(page);
    await blockExternalHosts(page);
    await page.route("**/api/v1/**", (r) => r.fulfill(json({ detail: "no" }, 404)));
    await page.route("**/api/v1/auth/guest", (r) => r.fulfill(json({ enabled: false })));
    let servida = await (await page.request.get("/version.json")).json();
    let pedidos = 0;
    await page.route("**/version.json*", (r) => {
      pedidos += 1;
      return r.fulfill(json(servida));
    });
    let cargas = 0;
    page.on("load", () => {
      cargas += 1;
    });
    await page.goto("/login");
    await expect.poll(() => pedidos).toBe(1);
    const email = page.getByLabel(/email/i).first();
    const boton = page.getByRole("button", { name: "Mostrar contraseña" });
    if (hizo === "escribió") await email.fill("ana@oido.test");
    if (hizo === "tocó un botón") await boton.click();
    if (hizo === "arrastró un pin") {
      // /login no tiene mapa: un marcador como el de MapLibre, sin `click`,
      // que es lo que pasa al arrastrarlo con el dedo.
      await page.evaluate(() => {
        const pin = document.createElement("div");
        pin.className = "maplibregl-marker";
        document.body.append(pin);
        pin.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      });
    }

    const visibilidad = (estado: "hidden" | "visible") =>
      page.evaluate((v) => {
        Object.defineProperty(document, "visibilityState", { configurable: true, value: v });
        document.dispatchEvent(new Event("visibilitychange"));
      }, estado);
    await visibilidad("hidden");
    await page.clock.setSystemTime(Date.now() + 20 * 60 * 1000);
    servida = { version: "version-nueva-e2e" };
    await visibilidad("visible");
    await expect.poll(() => pedidos).toBeGreaterThanOrEqual(2);

    if (hizo === "nada") {
      await expect.poll(() => cargas, { timeout: 15_000 }).toBe(2);
      return;
    }
    await page.waitForTimeout(1500);
    expect(cargas).toBe(1);
    if (hizo === "escribió") await expect(email).toHaveValue("ana@oido.test");
    if (hizo === "tocó un botón") await expect(page.getByRole("button", { name: "Ocultar contraseña" })).toBeVisible();
    // Al cambiar de pantalla, ahí sí.
    await page.getByRole("link", { name: /recuper|olvid/i }).first().click();
    await expect.poll(() => cargas, { timeout: 15_000 }).toBe(2);
  });
}
