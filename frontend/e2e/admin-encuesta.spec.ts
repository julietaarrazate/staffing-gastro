import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";

/** «Crecimiento» → Encuesta (ADR-0025): resumen y locales con contacto. API mockeada. */

const ADMIN = {
  id: "admin-1",
  email: "admin@oido.test",
  full_name: "Julieta Admin",
  role: "admin",
  status: "active",
  is_active: true,
  is_verified: true,
};

const RESUMEN = {
  total: 42,
  deciders: 30,
  with_contact: 9,
  team_model: { equipo_fijo: 10, por_turno: 12, mixto: 20 },
  eventuals_normal_month: { "0": 4, "1-3": 18, "4-10": 15, mas_de_10: 5 },
  roles: { mozo: 30, runner: 8, bacha: 12, barra: 15, barista: 4, cocina: 11, caja: 2, recepcion: 1, otro: 3 },
  pricing_preference: { mensualidad: 14, por_turno: 22, no_se: 6 },
  pay_per_shift_median_ars: 42000,
  pay_per_shift_samples: 31,
};

const ITEMS = [
  {
    id: "s-1",
    created_at: "2026-11-20T15:00:00Z",
    respondent_role: "encargado",
    business_name: "Lo de Ana",
    local_kind: "bar",
    barrio: "Palermo",
    team_model: "mixto",
    eventuals_normal_month: "4-10",
    eventuals_peak_month: "mas_de_10",
    roles: ["mozo", "barra"],
    current_channels: ["whatsapp"],
    pay_per_shift_ars: 45000,
    last_absence_outcome: ["doble_turno"],
    pricing_preference: "por_turno",
    wants_beta: true,
    contact_name: "Ana Pérez",
    phone: "+54 11 5555-0000",
    email: "ana@lodeana.com",
    consent_at: "2026-11-20T15:00:00Z",
    source: "grupo-palermo",
  },
];

async function mockAdmin(page: Page, vacia = false) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ADMIN) })
  );
  await page.route("**/api/v1/admin/leads/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) })
  );
  await page.route(/\/api\/v1\/admin\/leads(\?.*)?$/, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
  );
  await page.route("**/api/v1/admin/leads/summary**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ counts: {}, total: 0 }) })
  );
  await page.route("**/api/v1/admin/encuesta/summary", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(vacia ? { ...RESUMEN, total: 0, deciders: 0, with_contact: 0, pay_per_shift_median_ars: null, pay_per_shift_samples: 0 } : RESUMEN),
    })
  );
  await page.route(/\/api\/v1\/admin\/encuesta\?.*/, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(vacia ? { items: [], total: 0 } : { items: ITEMS, total: 1 }),
    })
  );
}

test("muestra el resumen y los locales que dejaron contacto", async ({ page }) => {
  await mockAdmin(page);
  await page.goto("/admin/leads");
  await page.getByRole("button", { name: "Encuesta" }).click();

  await expect(page.getByRole("heading", { name: "Encuesta para locales" })).toBeVisible();
  const resumen = page.getByRole("region", { name: "Resumen de la encuesta" });
  await expect(resumen.getByText("42", { exact: true })).toBeVisible();
  await expect(resumen.getByText("De dueños y encargados", { exact: true })).toBeVisible();
  await expect(resumen.getByText("30", { exact: true }).first()).toBeVisible();
  await expect(resumen.getByText("Con contacto para la beta")).toBeVisible();
  await expect(resumen.getByText("$ 42.000").or(resumen.getByText("$42.000"))).toBeVisible();
  await expect(resumen.getByText("Un poco de cada uno")).toBeVisible();

  const lista = page.getByRole("region", { name: "Locales con contacto" });
  await expect(lista.getByText("Lo de Ana")).toBeVisible();
  await expect(lista.getByRole("link", { name: "ana@lodeana.com" })).toHaveAttribute("href", "mailto:ana@lodeana.com");
  await expect(lista.getByText("Quiere la beta")).toBeVisible();
  await expect(lista.getByText(/Encargado o encargada/)).toBeVisible();
  await expect(lista.getByText("ref: grupo-palermo")).toBeVisible();
});

test("«Compartir la encuesta»: link público, copiar y WhatsApp con el mensaje listo", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __abierto: string[] }).__abierto = [];
    window.open = ((url: string) => {
      (window as unknown as { __abierto: string[] }).__abierto.push(String(url));
      return null;
    }) as typeof window.open;
  });
  await mockAdmin(page);
  await page.goto("/admin/leads");
  await page.getByRole("button", { name: "Encuesta" }).click();
  await expect(page.getByText("Compartir la encuesta")).toBeVisible();
  await expect(page.getByTestId("encuesta-link")).toHaveText("https://www.oido.com.ar/encuesta?ref=whatsapp");
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/encuesta-compartir.png`, fullPage: true });
  await page.getByRole("button", { name: "Mandar por WhatsApp" }).click();
  const abierto = await page.evaluate(() => (window as unknown as { __abierto: string[] }).__abierto);
  expect(abierto).toHaveLength(1);
  expect(abierto[0]).toContain("https://wa.me/?text=");
  expect(decodeURIComponent(abierto[0])).toContain("/encuesta?ref=whatsapp");
  await expect(page.getByRole("button", { name: "Copiar link" })).toBeVisible();
});

test("«Borrar contacto» pide confirmar en la página y saca a la persona de la lista", async ({ page }) => {
  await mockAdmin(page);
  let borrado = false;
  await page.route("**/api/v1/admin/encuesta/s-1/borrar-contacto", (route) => {
    borrado = true;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ...ITEMS[0], contact_name: null, phone: null, email: null }),
    });
  });
  page.on("dialog", (d) => {
    throw new Error(`no debe usar un diálogo del navegador: ${d.message()}`);
  });
  await page.goto("/admin/leads");
  await page.getByRole("button", { name: "Encuesta" }).click();
  await page.getByRole("button", { name: "Borrar contacto de Lo de Ana" }).click();
  const confirmar = page.getByRole("group", { name: /Confirmar el borrado del contacto de Lo de Ana/ });
  await expect(confirmar).toContainText("Queda la respuesta como estadística");
  expect(borrado).toBe(false);
  // Cancelar no borra.
  await confirmar.getByRole("button", { name: "Cancelar" }).click();
  expect(borrado).toBe(false);
  await page.getByRole("button", { name: "Borrar contacto de Lo de Ana" }).click();
  await confirmar.getByRole("button", { name: "Borrar contacto" }).click();
  await expect(page.getByText("Todavía nadie dejó su contacto")).toBeVisible();
  expect(borrado).toBe(true);
});

test("sin respuestas no inventa números", async ({ page }) => {
  await mockAdmin(page, true);
  await page.goto("/admin/leads");
  await page.getByRole("button", { name: "Encuesta" }).click();
  await expect(page.getByText("Sin datos")).toBeVisible();
  await expect(page.getByText("Todavía nadie dejó su contacto")).toBeVisible();
});

for (const tema of ["light", "dark"] as const) {
  test(`«Link copiado» se lee con el cursor encima, en la compu (${tema === "light" ? "claro" : "oscuro"})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.addInitScript((t) => localStorage.setItem("oido-theme", t), tema);
    await mockAdmin(page);
    await page.goto("/admin/leads");
    await page.getByRole("button", { name: "Encuesta" }).click();
    await page.getByRole("button", { name: "Copiar link" }).click();
    const copiado = page.getByRole("button", { name: "Link copiado" });
    await expect(copiado).toBeVisible();
    await page.waitForTimeout(400); // el cambio de color dura 250 ms
    const contraste = await copiado.evaluate((b) => {
      const luz = (color: string) => {
        const [r, g, a] = color.match(/[\d.]+/g)!.map(Number).slice(0, 3).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * a;
      };
      const estilo = getComputedStyle(b);
      const [x, y] = [luz(estilo.color), luz(estilo.backgroundColor)].sort((m, n) => n - m);
      return (x + 0.05) / (y + 0.05);
    });
    expect(contraste).toBeGreaterThan(7);
  });
}
