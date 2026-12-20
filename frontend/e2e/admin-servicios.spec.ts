import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * «Servicios» del panel: uso y cupo de cada servicio con semáforo, y los
 * vencimientos cargados a mano (ADR-0030).
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const ADMIN = { id: "admin-1", email: "admin@oido.test", full_name: "Ana Admin", role: "admin", status: "active", is_active: true, is_verified: true };
const medicion = (nombre: string, porcentaje: number, semaforo: string, detalle: string) => ({
  nombre,
  porcentaje,
  detalle,
  al_tope: "se corta hasta el mes que viene; no cobra",
  semaforo,
});
const servicio = (clave: string, nombre: string, semaforo: string, mediciones: unknown[], extra: Record<string, unknown> = {}) => ({
  clave,
  nombre,
  para_que: "Para algo",
  plan: "Gratis",
  panel_url: `https://panel.example/${clave}`,
  medido: true,
  que_mirar: "",
  semaforo,
  mediciones,
  ...extra,
});
const SERVICIOS = [
  servicio("neon", "Neon", "rojo", [
    medicion("Neon, espacio de la base", 41, "verde", "420 de 1024 MB"),
    medicion("Neon, horas de cómputo de la base", 96.4, "rojo", "96.4 de 100 horas de cómputo del mes"),
  ]),
  servicio("resend", "Resend", "amarillo", [medicion("Mails de hoy", 82, "amarillo", "78 de 95 mails de hoy (tope propio)")]),
  servicio("gemini", "Gemini", "verde", [medicion("Gemini (asistente y «describí el turno»)", 0, "verde", "sin llamadas hoy")]),
  servicio("cloudinary", "Cloudinary", "sin_dato", []),
  servicio("cloudflare", "Cloudflare", "a_mano", [], { medido: false, plan: "Workers Paid, unos USD 5 por mes", que_mirar: "Los pedidos del mes del Worker." }),
  servicio("render", "Render", "a_mano", [], { medido: false, que_mirar: "Las horas gratis del mes." }),
];
const vencimiento = (id: string, concepto: string, dias: number, semaforo: string, nota: string | null = null) => ({
  id,
  servicio: "NIC Argentina",
  concepto,
  vence: "2027-01-18",
  nota,
  dias,
  semaforo,
});
const VENCIMIENTOS = [
  vencimiento("v1", "Dominio oido.com.ar", 5, "rojo", "Se renueva con la clave fiscal"),
  vencimiento("v2", "Prueba de Workspace", 30, "amarillo"),
  vencimiento("v3", "Marca en el INPI", 400, "verde"),
];

async function panel(page: Page, vencimientos: unknown[]) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(ADMIN)));
  await page.route("**/api/v1/identity/claims/pending/summary**", (r) => r.fulfill(json({ total: 0, oldest_submitted_at: null, waiting_application: 0 })));
  await page.route("**/api/v1/admin/today**", (r) => r.fulfill(json({})));
  await page.route("**/api/v1/support/tickets**", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/admin/servicios", (r) =>
    r.fulfill(json({ aviso_porcentaje: 80, critico_porcentaje: 95, servicios: SERVICIOS, vencimientos }))
  );
}

for (const [nombre, ancho, alto] of [["390", 390, 844], ["1280", 1280, 800]] as const) {
  for (const tema of ["light", "dark"] as const) {
    test(`cada servicio con su semáforo y lo que vence (${nombre}, ${tema})`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await setTheme(page, tema);
      await panel(page, VENCIMIENTOS);
      await page.goto("/admin/servicios");
      await expect(page.getByRole("heading", { name: "Servicios", exact: true })).toBeVisible();

      // El semáforo va con palabras, no sólo con color.
      const neon = page.getByTestId("servicio-neon");
      await expect(neon.locator("[data-semaforo]").first()).toHaveText("Al límite");
      await expect(neon.getByRole("progressbar")).toHaveCount(2);
      await expect(neon).toContainText("96 %");
      await expect(neon).toContainText("Si llega al tope, se corta hasta el mes que viene; no cobra.");
      await expect(page.getByTestId("servicio-resend").locator("[data-semaforo]").first()).toHaveText("Cerca del tope");
      await expect(page.getByTestId("servicio-gemini").locator("[data-semaforo]").first()).toHaveText("Bien");
      // Se mide, pero ahora no hay lectura: no se pinta de verde.
      await expect(page.getByTestId("servicio-cloudinary")).toContainText("Sin dato");
      await expect(page.getByTestId("servicio-cloudinary")).toContainText("Ahora no se pudo leer el uso");
      // Cloudflare es pago y se mira en su panel.
      const cloudflare = page.getByTestId("servicios-a-mano").getByTestId("servicio-cloudflare");
      await expect(cloudflare).toContainText("Workers Paid");
      await expect(cloudflare).toContainText("Se mira a mano");
      await expect(cloudflare.getByRole("link", { name: "Abrir el panel de Cloudflare" })).toHaveAttribute("href", "https://panel.example/cloudflare");

      const filas = page.getByTestId("servicios-vencimientos").getByRole("listitem");
      await expect(filas).toHaveCount(3);
      await expect(filas.nth(0)).toContainText("NIC Argentina: Dominio oido.com.ar");
      await expect(filas.nth(0)).toContainText("18/01/2027");
      await expect(filas.nth(0)).toContainText("Vence en 5 días");
      await expect(filas.nth(0)).toContainText("Se renueva con la clave fiscal");
      await expect(filas.nth(1)).toContainText("Vence en 30 días");

      const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(sobra).toBeLessThanOrEqual(0);
      if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/admin-servicios_${nombre}_${tema}.png`, fullPage: true });
    });
  }
}

test("cargar un vencimiento manda los datos y vuelve a leer la lista", async ({ page }) => {
  await panel(page, []);
  let enviado: unknown = null;
  await page.route("**/api/v1/admin/servicios/vencimientos", async (r) => {
    enviado = r.request().postDataJSON();
    await r.fulfill(json(vencimiento("v9", "Dominio oido.com.ar", 200, "verde"), 201));
  });
  await page.goto("/admin/servicios");
  await expect(page.getByText("Todavía no hay vencimientos")).toBeVisible();
  await page.getByRole("button", { name: "Cargar vencimiento" }).click();
  const dialogo = page.getByRole("dialog", { name: "Cargar vencimiento" });
  // Se elige de la lista del catálogo; «Otro» deja escribir uno que no esté.
  await expect(dialogo.getByLabel("Servicio").locator("option")).toHaveText([
    "Elegí un servicio", "Neon", "Resend", "Gemini", "Cloudinary", "Cloudflare", "Render", "Otro",
  ]);
  await dialogo.getByLabel("Servicio").selectOption("Otro");
  await dialogo.getByLabel("¿Cuál?").fill("NIC Argentina");
  await dialogo.getByLabel("Qué vence").fill("Dominio oido.com.ar");
  await dialogo.getByLabel("Fecha de vencimiento").fill("2027-07-07");
  if (process.env.CAPTURAS) {
    await page.waitForTimeout(600); // que termine de entrar el diálogo
    await page.screenshot({ path: `${process.env.CAPTURAS}/admin-servicios_dialogo_390_light.png` });
  }
  await dialogo.getByRole("button", { name: "Guardar" }).click();
  await expect(dialogo).toHaveCount(0);
  expect(enviado).toEqual({ servicio: "NIC Argentina", concepto: "Dominio oido.com.ar", vence: "2027-07-07", nota: null });
});

test("cargar un vencimiento de un servicio de la lista no pide escribirlo", async ({ page }) => {
  await panel(page, []);
  let enviado: unknown = null;
  await page.route("**/api/v1/admin/servicios/vencimientos", async (r) => {
    enviado = r.request().postDataJSON();
    await r.fulfill(json(vencimiento("v9", "Plan Neon", 200, "verde"), 201));
  });
  await page.goto("/admin/servicios");
  await page.getByRole("button", { name: "Cargar vencimiento" }).click();
  const dialogo = page.getByRole("dialog", { name: "Cargar vencimiento" });
  await dialogo.getByLabel("Servicio").selectOption("Neon");
  await expect(dialogo.getByLabel("¿Cuál?")).toHaveCount(0);
  await dialogo.getByLabel("Qué vence").fill("Plan Neon");
  await dialogo.getByLabel("Fecha de vencimiento").fill("2027-07-07");
  await dialogo.getByRole("button", { name: "Guardar" }).click();
  await expect(dialogo).toHaveCount(0);
  expect(enviado).toEqual({ servicio: "Neon", concepto: "Plan Neon", vence: "2027-07-07", nota: null });
});

test("editar trae los datos cargados y borrar pide confirmar", async ({ page }) => {
  await panel(page, VENCIMIENTOS);
  const pedidos: string[] = [];
  await page.route("**/api/v1/admin/servicios/vencimientos/v1", async (r) => {
    pedidos.push(r.request().method());
    await r.fulfill(r.request().method() === "DELETE" ? { status: 204 } : json(VENCIMIENTOS[0]));
  });
  await page.goto("/admin/servicios");
  await page.getByRole("button", { name: "Editar Dominio oido.com.ar" }).click();
  const dialogo = page.getByRole("dialog", { name: "Editar vencimiento" });
  // «NIC Argentina» no está en el catálogo: entra como «Otro», con el nombre escrito.
  await expect(dialogo.getByLabel("Servicio")).toHaveValue("__otro");
  await expect(dialogo.getByLabel("¿Cuál?")).toHaveValue("NIC Argentina");
  await expect(dialogo.getByLabel("Qué vence")).toHaveValue("Dominio oido.com.ar");
  await expect(dialogo.getByLabel("Fecha de vencimiento")).toHaveValue("2027-01-18");
  await expect(dialogo.getByLabel("Nota (opcional)")).toHaveValue("Se renueva con la clave fiscal");
  await dialogo.getByRole("button", { name: "Borrar", exact: true }).click();
  expect(pedidos).toEqual([]);
  await dialogo.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(dialogo).toHaveCount(0);
  expect(pedidos).toEqual(["DELETE"]);
});

test("si guardar falla, el error queda en el diálogo y no se pierde lo escrito", async ({ page }) => {
  await panel(page, []);
  await page.route("**/api/v1/admin/servicios/vencimientos", (r) =>
    r.fulfill(json({ detail: "Ya hay muchos vencimientos cargados. Borrá los que ya pasaron." }, 409))
  );
  await page.goto("/admin/servicios");
  await page.getByRole("button", { name: "Cargar vencimiento" }).click();
  const dialogo = page.getByRole("dialog", { name: "Cargar vencimiento" });
  await dialogo.getByLabel("Servicio").selectOption("Otro");
  await dialogo.getByLabel("¿Cuál?").fill("NIC");
  await dialogo.getByLabel("Qué vence").fill("Dominio");
  await dialogo.getByLabel("Fecha de vencimiento").fill("2027-07-07");
  await dialogo.getByRole("button", { name: "Guardar" }).click();
  await expect(dialogo.getByText("Ya hay muchos vencimientos cargados")).toBeVisible();
  await expect(dialogo.getByLabel("¿Cuál?")).toHaveValue("NIC");
});
