// Lo que se le pide al asistente y lo que contesta no queda en las grabaciones de
// uso ni en lo que se mide: puede nombrar a una persona («¿Juan Pérez está
// verificado?»). Es la misma marca que ya llevan el chat y las consultas a
// soporte (`ph-no-capture`, ADR-0044). Repaso de los asistentes de IA, 2026-12-28.
import { test, expect } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications } from "./mocks";

const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

const CUENTAS = {
  comercio: {
    usuario: { id: "user-1", email: "comercio@oido.test", full_name: "Bar La Esquina", role: "employer", status: "activo", is_active: true, is_verified: true },
    cupo: "**/api/v1/assistant/quota",
    pregunta: "¿Juan Pérez está verificado?",
    respuesta: { intent: "consultar_verificacion", verification_full_name: "Juan Pérez", verification_verified: false, remaining_today: 19 },
    seLee: "No, Juan Pérez todavía no verificó su identidad.",
  },
  trabajador: {
    usuario: { id: "user-2", email: "trabajador@oido.test", full_name: "Ana Pérez", role: "worker", status: "activo", is_active: true, is_verified: true },
    cupo: "**/api/v1/assistant/worker-quota",
    pregunta: "¿Me conviene el turno del bar de Jorge Ruiz?",
    respuesta: { intent: "fuera_de_tema", message: "Con eso no te puedo ayudar. Probá buscando un turno.", remaining_today: 19 },
    seLee: "Con eso no te puedo ayudar. Probá buscando un turno.",
  },
} as const;

for (const [quien, cuenta] of Object.entries(CUENTAS)) {
  test(`${quien}: la pregunta al asistente y su respuesta van marcadas para no grabarse`, async ({ page }) => {
    await injectSession(page);
    await blockExternalHosts(page);
    await mockEmptyNotifications(page);
    await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(cuenta.usuario)));
    await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json({ id: "c1", name: "Bar La Esquina" })));
    await page.route(cuenta.cupo, (r) => r.fulfill(json({ remaining_today: 20, daily_limit: 20 })));
    await page.route("**/api/v1/assistant/**", (r) =>
      r.request().method() === "POST" ? r.fulfill(json(cuenta.respuesta)) : r.fallback()
    );
    await page.goto("/assistant");

    await page.locator("textarea").fill(cuenta.pregunta);
    await page.getByRole("button", { name: "Enviar" }).click();
    const pregunta = page.getByText(cuenta.pregunta, { exact: true });
    const respuesta = page.getByText(cuenta.seLee, { exact: true });
    await expect(pregunta).toBeVisible();
    await expect(respuesta).toBeVisible();

    // Cada texto queda dentro de algo marcado `ph-no-capture` (él mismo o quien lo contiene).
    for (const texto of [pregunta, respuesta]) {
      expect(await texto.evaluate((el) => el.closest(".ph-no-capture") !== null)).toBe(true);
    }
  });
}
