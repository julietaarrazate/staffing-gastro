// Los dos asistentes (comercio y trabajador) tienen el mismo dictado que
// «Publicar turno»: muestran lo que se va entendiendo mientras se habla y
// explican por qué no anduvo el micrófono, en vez de apagarse sin decir nada
// (Julieta, 2026-12-19: «que el micrófono funcione»).
import { test, expect, type Page } from "@playwright/test";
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
  },
  trabajador: {
    usuario: { id: "user-2", email: "trabajador@oido.test", full_name: "Ana Pérez", role: "worker", status: "activo", is_active: true, is_verified: true },
    cupo: "**/api/v1/assistant/worker-quota",
  },
} as const;

/** Reconocimiento de voz de mentira que la prueba maneja, sin micrófono. */
async function conDictadoDeMentira(page: Page) {
  await page.addInitScript(() => {
    class Falso {
      lang = "";
      interimResults = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e?: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        (window as unknown as { __dictado: Falso }).__dictado = this;
      }
      stop() {
        this.onend?.();
      }
    }
    (window as unknown as { webkitSpeechRecognition: unknown }).webkitSpeechRecognition = Falso;
    (window as unknown as { SpeechRecognition: unknown }).SpeechRecognition = Falso;
  });
}

for (const [quien, cuenta] of Object.entries(CUENTAS)) {
  test(`${quien}: el asistente muestra lo que se dicta y dice por qué no anduvo el micrófono`, async ({ page }) => {
    await conDictadoDeMentira(page);
    await injectSession(page);
    await blockExternalHosts(page);
    await mockEmptyNotifications(page);
    await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(cuenta.usuario)));
    await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json({ id: "c1", name: "Bar La Esquina" })));
    await page.route(cuenta.cupo, (r) => r.fulfill(json({ remaining_today: 20, daily_limit: 20 })));
    await page.goto("/assistant");

    const campo = page.getByRole("textbox");
    await page.getByRole("button", { name: "Dictar por voz" }).click();
    await page.evaluate(() => {
      const r = (window as unknown as { __dictado: { onresult: (e: unknown) => void } }).__dictado;
      r.onresult({ results: [{ 0: { transcript: "mozo para el sábado" }, isFinal: false }] });
    });
    await expect(page.getByTestId("dictado-en-vivo")).toContainText("mozo para el sábado");
    // Lo que se va dictando tampoco se graba ni se mide (ADR-0044): es lo mismo
    // que después queda en la burbuja de la pregunta.
    await expect(page.getByTestId("dictado-en-vivo")).toHaveClass(/ph-no-capture/);
    await page.evaluate(() => {
      const r = (window as unknown as { __dictado: { onresult: (e: unknown) => void } }).__dictado;
      r.onresult({ results: [{ 0: { transcript: "mozo para el sábado" }, isFinal: true }] });
    });
    await expect(campo).toHaveValue("mozo para el sábado");

    await page.getByRole("button", { name: "Detener dictado" }).click();
    await page.getByRole("button", { name: "Dictar por voz" }).click();
    await page.evaluate(() => {
      (window as unknown as { __dictado: { onerror: (e: unknown) => void } }).__dictado.onerror({ error: "not-allowed" });
    });
    await expect(page.getByTestId("dictado-error")).toContainText("No tenemos permiso para usar el micrófono");
    await expect(page.getByRole("button", { name: "Dictar por voz" })).toBeVisible();

    // Si después el envío falla, se ve el motivo del envío, no el aviso viejo
    // del micrófono (revisión del 2026-12-19).
    await page.route("**/api/v1/assistant/**", (r) =>
      r.request().method() === "POST"
        ? r.fulfill(json({ detail: "El asistente no está disponible ahora." }, 503))
        : r.fallback()
    );
    await page.getByRole("button", { name: "Enviar" }).click();
    await expect(page.getByTestId("dictado-error")).toHaveCount(0);
    await expect(page.getByText("El asistente no está disponible ahora.")).toBeVisible();
  });
}

for (const [quien, cuenta] of Object.entries(CUENTAS)) {
  test(`${quien}: sin dictado en el navegador no hay micrófono y dice qué hacer`, async ({ page }) => {
    await page.addInitScript(() => {
      delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
      delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
    });
    await injectSession(page);
    await blockExternalHosts(page);
    await mockEmptyNotifications(page);
    await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(cuenta.usuario)));
    await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json({ id: "c1", name: "Bar La Esquina" })));
    await page.route(cuenta.cupo, (r) => r.fulfill(json({ remaining_today: 500, daily_limit: 500 })));
    await page.goto("/assistant");

    await expect(page.getByTestId("dictado-sin-soporte")).toHaveText(/no permite dictar; escribilo o probá con Chrome/);
    // Sin dictado no hay botón roto: sólo la explicación.
    await expect(page.getByRole("button", { name: /Dictar por voz/ })).toHaveCount(0);
    // La cabecera «Pase» y el botón «Enviar»; con 500 consultas no hay contador.
    await expect(page.getByRole("heading", { name: "Asistente" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Enviar" })).toBeVisible();
    await expect(page.getByTestId("asistente-cupo")).toHaveCount(0);
  });
}
