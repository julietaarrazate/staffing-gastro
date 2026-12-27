import { test, expect, type Page } from "@playwright/test";
import { GENTE_POR_ZONA } from "./guardian-mocks";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const ADMIN = { id: "admin-1", email: "admin@oido.test", full_name: "Julieta Arrazate", role: "admin", status: "active", is_active: true, is_verified: true };
const NOMBRES = ["Ana Mozo", "Pepe Bodegón", "María de los Ángeles Fernández de la Vega Rodríguez Alcántara-Montenegro", "Beto Cocina", "Caro Barra", "Dante Salón", "Eli Runner", "Fede Chef", "Gabi Mozo", "Hugo Bartender"];
const USERS = NOMBRES.map((n, i) => ({ id: `u${i}`, email: i === 2 ? "maria.de.los.angeles.fernandez.de.la.vega.alcantara@correo-larguisimo-ejemplo.com.ar" : `${n.split(" ")[0].toLowerCase()}@mail.com`, full_name: n, role: i % 3 === 1 ? "employer" : "worker", status: i === 1 ? "suspended" : "active", is_verified: i % 2 === 0, created_at: "2026-09-01T12:00:00Z", photo_url: null }));
const STATS = { total_users: 120, workers: 70, employers: 40, admins: 1, active: 110, suspended: 3, verified: 90, coverage_sample_size: 15, avg_time_to_fill_minutes: 8, pct_filled_under_10_min: 80, shift_assignment_rate_sample_size: 10, shift_assignment_rate_pct: 70, shift_completion_rate_sample_size: 10, shift_completion_rate_pct: 50, application_acceptance_sample_size: 20, application_to_acceptance_rate_pct: 35, no_show_sample_size: 8, no_show_rate_pct: 12.5, worker_completion_repeat_sample_size: 6, worker_completion_repeat_rate_pct: 66, employer_return_30d_sample_size: 4, employer_return_30d_rate_pct: 25 };
const PS = (n: number) => ({ start: "2026-11-14", end: "2026-11-21", shifts_published: n, shifts_covered: n - 2, covered_pct: 80, covered_under_10_min_pct: 60, avg_minutes_to_cover: 12, applications: 40, median_minutes_to_cover: 9, short_notice_covered: 5, short_notice_under_10_min_pct: 50, fulfilled: 6, fulfilled_pct: 90, active_companies: 8, companies_with_covered: 6 });
const WEEKS = Array.from({ length: 6 }, (_, i) => ({ start: new Date(Date.UTC(2026, 9, 12 + i * 7)).toISOString().slice(0, 10), end: new Date(Date.UTC(2026, 9, 18 + i * 7)).toISOString().slice(0, 10), in_progress: i === 5, shifts_published: 10 + i, shifts_covered: 8 + i, covered_pct: 80, fulfilled: 6, fulfilled_pct: 85, median_minutes_to_cover: 9, short_notice_covered: 3, short_notice_under_10_min_pct: 50, active_companies: 6, companies_with_covered: 5, signups_workers: 4 + i, signups_companies: 2, signups_by_origin: [{ origin: "instagram", workers: 2, companies: 1, total: 3 }] }));
const DETAIL = (id: string) => {
  const u = USERS.find((x) => x.id === id) ?? USERS[0];
  const emp = u.role === "employer";
  return { user: u, worker: emp ? null : { city: "Palermo", skills: ["mozo", "bartender"], years_experience: 3, is_available: true, rating: 4.6, events_completed: 12, punctuality_rate: 0.92, cancellations: 1, no_shows: 0, level: "plata" }, company: emp ? { name: "Bodegón Pepe", category: "bodegon", address: "Thames 1234", city: "Palermo", rating: 4.2, events_published: 20, on_time_payment_rate: 0.9, payments_recorded: 10, late_cancellations: 1 } : null,
    subscription: emp ? { plan_code: "basico", plan_name: "Básico", chosen_plan_code: "pro", chosen_plan_name: "Pro", chosen_plan_at: "2026-10-02T12:00:00Z", commitment: null } : null,
    recent_shifts: [1, 2, 3].map((k) => ({ id: `s${k}`, title: k === 1 ? "Mozo para cena de egresados con nombre muy largo de verdad" : "Mozo para cena", position: "mozo", start_at: "2026-10-18T23:00:00Z", status: "finalizado", pay_amount: "25000.00" })),
    tickets: [{ id: "t1", subject: "No me llegan avisos", status: "abierto", created_at: "2026-10-19T12:00:00Z" }] };
};
const TICKETS = ["No me llegan avisos", "Quiero cambiar la dirección del local", "No puedo subir mi foto", "No me llegó el pago", "No puedo entrar a mi cuenta", "Una duda sobre el plan"].map((s, i) => ({ id: `t${i}`, user_id: `u${i}`, user_full_name: NOMBRES[i], user_email: "x@x.com", user_role: i % 2 ? "employer" : "worker", category: ["otro", "mi_cuenta", "cv_documentos", "pagos", "mi_cuenta", "general"][i], subject: s, status: "abierto", message_count: i + 1, last_message_at: null, created_at: null, shift_title: i % 3 === 0 ? "Mozo para cena" : null, shift_start_at: i % 3 === 0 ? "2026-11-21T22:00:00Z" : null, company_name: i === 1 ? "Bodegón Pepe" : null }));
const LEADS = [1, 2, 3, 4, 5, 6].map((k) => ({ id: `ld${k}`, osm_ref: `n${k}`, name: k === 1 ? "Restaurante con un nombre larguísimo que no entra en una línea" : `Bar ${k}`, kind: "restaurante", barrio: "Palermo", latitude: -34.5, longitude: -58.4, address: "Thames 1234", phone: "+54 11 5555 0000", website: null, instagram: "@bar", email: null, status: ["nuevo", "contactado", "nuevo", "visitado", "interesado", "nuevo"][k - 1], notes: k === 2 ? "Hablé con el encargado, volver el jueves" : "", priority: [2, 1, 2, 0, 1, 0][k - 1], contacted_at: null, updated_at: null }));
const CLAIMS = [["Ana Mozo", false], ["Bodegón Pepe", true], ["Dante Runner", false], ["Café Cuyo", true]].map(([n, b], i) => ({ claim_id: `c${i}`, user_id: `u${i}`, claim_type: b ? "constancia_afip" : "documento_verificado", full_name: b ? "Sofía Ejemplo" : n, company_name: b ? n : null, submitted_at: "2026-10-20T12:00:00Z", evidences: b ? [{ evidence_id: `e${i}`, evidence_type: "constancia_afip", available: true }] : [{ evidence_id: `e${i}a`, evidence_type: "dni_frente", available: false }, { evidence_id: `e${i}b`, evidence_type: "dni_dorso", available: false }, { evidence_id: `e${i}c`, evidence_type: "selfie", available: false }] }));
const ENC = { total: 24, deciders: 18, with_contact: 9, team_model: { equipo_fijo: 4, por_turno: 6, mixto: 8 }, eventuals_normal_month: { "0": 2, "1-3": 5, "4-10": 8, mas_de_10: 3 }, roles: { mozo: 12, barra: 7, cocina: 5 }, pricing_preference: { mensualidad: 9, por_turno: 6, no_se: 3 }, pay_per_shift_median_ars: 40000, pay_per_shift_samples: 15 };
const ENC_LISTA = { total: 2, items: [1, 2].map((k) => ({ id: `r${k}`, created_at: `2026-11-0${k}T12:00:00Z`, respondent_role: "dueno", business_name: k === 1 ? "Bar Lavalle" : "Café Cuyo", local_kind: k === 1 ? "bar" : "cafe", barrio: "Palermo", team_model: "mixto", eventuals_normal_month: "4-10", eventuals_peak_month: "mas_de_10", roles: ["mozo", "barra"], current_channels: ["whatsapp"], pay_per_shift_ars: 40000, last_absence_outcome: [], pricing_preference: "mensualidad", wants_beta: true, contact_name: k === 1 ? "Marcos Ejemplo" : "Sofía Ejemplo", phone: "+54 11 5555 0000", email: k === 1 ? "bar@ejemplo.com" : null, consent_at: null, source: "instagram" })) };

/**
 * ADR-0033 (2026-12-08): la administración en tarjetas (maquetas
 * `docs/design-system/propuestas/compu-tarjetas/admin-*.html`). A 1440 y 1920 px:
 * el menú es una tarjeta fija a la izquierda, los controles de cada pantalla van en
 * el encabezado, las grillas de cada pantalla (Hoy 4 + 8, en vivo y soporte en 3,
 * personas en 2, ficha 4 + 8, verificación 2x2, seguridad 5 + 7 y el alta 6 + 6),
 * un solo botón tomate en el contenido (ADR-0039) y sin correr de costado. En el celular (390)
 * el menú sigue siendo el de hoy.
 */
type Opts = { vacio?: boolean; sinDosPasos?: boolean };
async function mock(page: Page, o: Opts = {}) {
  await injectSession(page); await skipSplash(page); await blockExternalHosts(page); await mockEmptyNotifications(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(ADMIN)));
  await page.route("**/api/v1/admin/stats", (r) => r.fulfill(json(STATS)));
  await page.route("**/api/v1/admin/today", (r) => r.fulfill(json({ urgent_uncovered: 2, no_shows_today: 1 })));
  await page.route("**/api/v1/identity/claims/pending", (r) => r.fulfill(json(o.vacio ? [] : CLAIMS)));
  await page.route("**/api/v1/identity/evidence/**", (r) => r.fulfill(json({ url: "https://example.com/x.pdf", expires_at: null })));
  await page.route("**/api/v1/support/tickets?**", (r) => r.fulfill(json(o.vacio ? [] : TICKETS)));
  await page.route("**/api/v1/admin/leads/summary**", (r) => r.fulfill(json({ counts: { nuevo: 14, contactado: 3, visitado: 0, interesado: 1, alta: 0, dado_de_alta: 0, descartado: 2 }, total: 20, snapshots: { Palermo: "2026-11-24T12:00:00Z" } })));
  await page.route("**/api/v1/admin/leads/barrios", (r) => r.fulfill(json(["Palermo", "Recoleta"])));
  await page.route(/\/api\/v1\/admin\/users\?/, (r) => r.fulfill(json(o.vacio ? [] : USERS)));
  await page.route(/\/api\/v1\/admin\/users\/u\d+$/, (r) => r.fulfill(json(DETAIL(new URL(r.request().url()).pathname.split("/").pop()!))));
  await page.route("**/api/v1/admin/period-metrics**", (r) => r.fulfill(json({ days: 7, current: PS(10), previous: PS(8), signups_by_origin: [{ origin: "instagram", workers: 3, companies: 1, total: 4 }, { origin: null, workers: 1, companies: 0, total: 1 }] })));
  await page.route("**/api/v1/admin/weekly-metrics**", (r) => r.fulfill(json({ weeks: WEEKS })));
  await page.route("**/api/v1/admin/people-by-zone", (r) => r.fulfill(json(GENTE_POR_ZONA)));
  await page.route("**/api/v1/admin/subscription-stats", (r) => r.fulfill(json({ mrr_ars: "150000", total_companies: 40, companies_by_plan: { inicial: 30, pro: 10 }, companies_at_plan_limit: 2, billing_enabled: false, companies_with_chosen_plan: { basico: 8, pro: 5 }, committed_companies: 3, committed_mrr_ars: "45000" })));
  await page.route("**/api/v1/admin/test-accounts", (r) => r.fulfill(json([{ id: "ta1", email: "a@a.com", full_name: "Test Trabajador", role: "worker" }, { id: "ta2", email: "b@a.com", full_name: "Test Comercio", role: "employer" }])));
  await page.route("**/api/v1/auth/2fa", (r) => r.fulfill(json(o.sinDosPasos ? { enabled: false, enabled_at: null, recovery_codes_left: 0 } : { enabled: true, enabled_at: "2026-10-01T12:00:00Z", recovery_codes_left: 8 })));
  await page.route("**/api/v1/auth/2fa/setup", (r) => r.fulfill(json({ secret: "JBSWY3DPEHPK3PXP", otpauth_uri: "otpauth://totp/Oido:a@a.com?secret=JBSWY3DPEHPK3PXP&issuer=Oido" })));
  await page.route("**/api/v1/admin/live-shifts**", (r) => r.fulfill(json(o.vacio ? { generated_at: "2026-11-21T15:00:00Z", total: 0, urgent: 0, nobody_near: 0, no_shows: 0, shifts: [] } : { generated_at: "2026-11-21T15:00:00Z", total: 6, urgent: 2, nobody_near: 1, no_shows: 1, shifts: [1, 2, 3, 4, 5, 6].map((k) => ({ id: `l${k}`, title: k === 1 ? "Cobertura de salón para evento" : "Barra", position: "mozo", status: k === 3 ? "asignado" : "publicado", start_at: "2026-11-21T22:00:00Z", end_at: "2026-11-22T02:00:00Z", city: "Palermo", company_name: "Bodegón Pepe", urgent: k === 1 || k === 6, notified_count: k === 1 ? 0 : 12, published_at: "2026-11-21T14:00:00Z", minutes_open: 25 * k, applications: k - 1 })) })));
  await page.route("**/api/v1/admin/leads?**", (r) => r.fulfill(json(o.vacio ? [] : LEADS)));
  await page.route("**/api/v1/admin/encuesta/summary", (r) => r.fulfill(json(ENC)));
  await page.route("**/api/v1/admin/encuesta?**", (r) => r.fulfill(json(ENC_LISTA)));
}


const box = async (page: Page, sel: string, n = 0) => (await page.locator(sel).nth(n).boundingBox())!;
const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
async function abrir(page: Page, ancho: number, ruta: string, espera: string, o: Opts = {}, tema: "light" | "dark" = "light") {
  await page.setViewportSize({ width: ancho, height: 900 });
  await mock(page, o);
  await setTheme(page, tema);
  await page.goto(ruta);
  await page.getByText(espera).first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(300);
}
/** Los botones tomate visibles del contenido (la barra de arriba tiene el suyo). */
const tomates = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("main button, main a")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && /rgb\(184, 50, 28\)/.test(getComputedStyle(el).backgroundImage + getComputedStyle(el).backgroundColor);
    }).length,
  );

for (const ancho of [1440, 1920]) {
  test.describe(`administración en tarjetas, ${ancho} px`, () => {
    test("el menú es una tarjeta fija a la izquierda y el título es uno solo", async ({ page }) => {
      await abrir(page, ancho, "/admin/personas", "Ana Mozo");
      await expect(page.locator("h1")).toHaveCount(1);
      const menu = await box(page, ".admin-menu");
      expect(Math.round(menu.width)).toBe(232);
      expect(await page.locator(".admin-menu").evaluate((el) => getComputedStyle(el).position)).toBe("sticky");
      const links = await page.locator(".admin-menu a").allInnerTexts();
      expect(links.join(" ")).toContain("Verificación");
      await sinScrollLateral(page);
    });

    test("Hoy: Turnos de hoy (4) y Pendientes (8) arriba; abajo, los números (8) y la promesa (4) en la misma fila", async ({ page }) => {
      await abrir(page, ancho, "/admin", "8 min");
      const hoy = await box(page, '.tarjeta-compu:has-text("Turnos de hoy")');
      const pend = await box(page, '.tarjeta-compu:has-text("Pendientes")');
      const promesa = await box(page, ".tarjeta-protagonista");
      expect(Math.abs(hoy.y - pend.y)).toBeLessThan(2);
      expect(pend.width / hoy.width).toBeGreaterThan(1.7);
      expect(promesa.y).toBeGreaterThan(hoy.y + hoy.height);
      // Toda la portada entra en la ventana de una notebook (1440 × 800), sin bajar.
      const numeros = (await page.getByTestId("hoy-en-numeros").boundingBox())!;
      expect(Math.abs(numeros.y - promesa.y)).toBeLessThan(2);
      expect(Math.abs(numeros.height - promesa.height)).toBeLessThan(2);
      expect(promesa.y + promesa.height).toBeLessThanOrEqual(800);
      await sinScrollLateral(page);
    });

    test("Turnos en vivo: filtros y Actualizar en el encabezado; 3 por fila, y 4 en un monitor ancho", async ({ page }) => {
      await abrir(page, ancho, "/admin/en-vivo", "Cobertura de salón");
      const menu = await box(page, ".admin-menu");
      const actualizar = await box(page, 'button:has-text("Actualizar")');
      expect(actualizar.y + actualizar.height).toBeLessThan(menu.y);
      const tops = await page.locator(".admin-lista-3 > li").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
      const porFila = ancho === 1920 ? 4 : 3;
      expect(tops.length).toBeGreaterThanOrEqual(4);
      expect(tops.slice(0, porFila).every((t) => Math.abs(t - tops[0]) < 2)).toBe(true);
      if (tops.length > porFila) expect(tops[porFila]).toBeGreaterThan(tops[0] + 50);
      await sinScrollLateral(page);
    });

    test("Personas: buscador y filtros en una tarjeta; la gente en dos columnas, y tres en un monitor ancho", async ({ page }) => {
      await abrir(page, ancho, "/admin/personas", "Ana Mozo");
      const filas = await page.locator(".filas-compu-2 > li").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
      expect(new Set(filas).size).toBe(ancho === 1920 ? 3 : 2);
      await page.getByRole("button", { name: "Comercios" }).click();
      await expect(page.getByText("Pepe Bodegón").first()).toBeVisible();
    });

    test("La ficha: identidad y Soporte (4) junto a los datos (8), con las acciones en el encabezado", async ({ page }) => {
      await abrir(page, ancho, "/admin/personas/u1", "Como comercio");
      const izq = await box(page, ".admin-c4");
      const der = await box(page, ".admin-c8");
      expect(Math.abs(izq.y - der.y)).toBeLessThan(2);
      expect(der.width / izq.width).toBeGreaterThan(1.8);
      const menu = await box(page, ".admin-menu");
      expect((await box(page, 'button:has-text("Confirmar email")')).y).toBeLessThan(menu.y);
      await sinScrollLateral(page);
    });

    test("La ficha de quien trabaja usa la misma grilla", async ({ page }) => {
      await abrir(page, ancho, "/admin/personas/u0", "Como trabajador");
      expect(await page.locator(".admin-c4").count()).toBeGreaterThan(0);
      await expect(page.getByText("Como trabajador").first()).toBeVisible();
    });

    test("Verificación: 2x2 y el rechazo pide el motivo dentro de la tarjeta", async ({ page }) => {
      await abrir(page, ancho, "/admin/verificacion", "Ana Mozo");
      const c = await page.locator(".admin-grilla > .tarjeta-compu").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; }));
      expect(c.length).toBe(4);
      expect(new Set(c.map((x) => x[0])).size).toBe(2);
      await page.getByRole("button", { name: "Rechazar" }).nth(2).click();
      await expect(page.getByText("Motivo del rechazo (opcional)")).toBeVisible();
    });

    test("Soporte: pestañas en el encabezado y tickets en 3 columnas", async ({ page }) => {
      await abrir(page, ancho, "/admin/support", "No me llegan avisos");
      const menu = await box(page, ".admin-menu");
      expect((await box(page, '[data-pestanas]')).y).toBeLessThan(menu.y);
      const lefts = await page.locator(".admin-lista-3 > a").evaluateAll((els) => els.slice(0, 3).map((e) => Math.round(e.getBoundingClientRect().left)));
      expect(new Set(lefts).size).toBe(3);
    });

    test("Leads: un solo tomate (Agregar comercio a mano), pestañas arriba y comercios en 3", async ({ page }) => {
      await abrir(page, ancho, "/admin/leads", "Bar 2");
      expect(await tomates(page)).toBe(1);
      const menu = await box(page, ".admin-menu");
      expect((await box(page, 'button:has-text("Encuesta")')).y).toBeLessThan(menu.y);
      const lefts = await page.locator(".admin-lista-3 > li").evaluateAll((els) => els.slice(0, 3).map((e) => Math.round(e.getBoundingClientRect().left)));
      expect(new Set(lefts).size).toBe(3);
      await page.getByRole("button", { name: "Encuesta" }).click();
      await expect(page.getByText("Bar Lavalle")).toBeVisible();
      expect(await page.locator(".indicador-compu").count()).toBe(4);
      await sinScrollLateral(page);
    });

    test("Métricas: Usuarios junto a la promesa", async ({ page }) => {
      await abrir(page, ancho, "/admin/metricas", "Suscripciones");
      const usuarios = await box(page, '.tarjeta-compu:has-text("Usuarios")');
      const promesa = await box(page, ".tarjeta-protagonista");
      expect(Math.abs(usuarios.y - promesa.y)).toBeLessThan(2);
      expect(promesa.x).toBeGreaterThan(usuarios.x + usuarios.width - 1);
      await sinScrollLateral(page);
    });

    test("Herramientas: una tarjeta ancha", async ({ page }) => {
      await abrir(page, ancho, "/admin/herramientas", "Ver como comercio");
      const card = await box(page, ".tarjeta-compu");
      const menu = await box(page, ".admin-menu");
      expect(card.width).toBeGreaterThan(menu.width * 3);
    });

    test("Seguridad: estado (5) y acciones (7); el código se abre debajo de las acciones", async ({ page }) => {
      await abrir(page, ancho, "/admin/seguridad", "Te quedan 8");
      const estado = await box(page, ".admin-c5");
      const acciones = await box(page, ".admin-c7");
      expect(Math.abs(estado.y - acciones.y)).toBeLessThan(2);
      const antes = acciones.height;
      await page.getByRole("button", { name: "Generar códigos nuevos" }).click();
      await page.waitForTimeout(300);
      expect((await box(page, ".admin-c7")).height).toBeGreaterThan(antes + 20);
    });

    test("El alta de la verificación en dos pasos no lleva menú y pone el QR junto al código", async ({ page }) => {
      await abrir(page, ancho, "/admin/seguridad", "Activar la verificación", { sinDosPasos: true });
      await expect(page.locator(".admin-menu")).toHaveCount(0);
      await page.getByRole("button", { name: "Activar la verificación" }).click();
      await page.getByText("Escaneá este código").waitFor();
      const c = await page.locator(".admin-grilla > .admin-c6").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
      expect(c.length).toBe(2);
      expect(c[0]).not.toBe(c[1]);
      await sinScrollLateral(page);
    });

    test("en oscuro las tarjetas no quedan blancas", async ({ page }) => {
      await abrir(page, ancho, "/admin/personas", "Ana Mozo", {}, "dark");
      const fondo = await page.locator(".tarjeta-compu").first().evaluate((el) => getComputedStyle(el).backgroundColor);
      const [r, g, b] = fondo.match(/\d+/g)!.map(Number);
      expect(r + g + b).toBeLessThan(300);
    });
  });
}

test("en el celular (390) el menú no es una tarjeta fija ni hay corrimiento", async ({ page }) => {
  await abrir(page, 390, "/admin/personas", "Ana Mozo");
  expect(await page.locator(".admin-menu").evaluate((el) => getComputedStyle(el).position)).not.toBe("sticky");
  await sinScrollLateral(page);
});
