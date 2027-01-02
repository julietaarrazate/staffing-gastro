import { test, expect } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, enDias, isoEnDias } from "./mocks";
import { LOCAL, mockLocales, ponerHorario, ponerPago } from "./turno-pasos";

/**
 * Turno por texto libre (P2, auditoría de producto 2026-08-10): el comercio
 * describe el turno en texto libre y la IA PRECARGA los pasos del wizard
 * (puesto, horario, pago) — nunca publica nada sola, el comercio sigue
 * revisando y confirmando cada paso a mano.
 */
test("describir el turno con texto precarga el wizard, sin publicar nada solo", async ({
  page,
}) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);

  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "user-2",
        email: "demo.palermo@staffya.com",
        full_name: "Comercio Demo",
        role: "employer",
        status: "activo",
        is_active: true,
        is_verified: true,
      }),
    })
  );

  let parseRequestBody: Record<string, unknown> | null = null;
  await page.route("**/api/v1/shifts/parse-text", (route) => {
    parseRequestBody = route.request().postDataJSON();
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        position: "mozo",
        start_at: isoEnDias(30, "20:00"),
        end_at: isoEnDias(31, "02:00"),
        pay_amount: "45000",
        urgent: false,
        meal: false,
        tips: true,
        dress_code: null,
      }),
    });
  });

  // El local tiene su dirección cargada: el último paso la usa sin pedir
  // la zona otra vez (auditoría de interfaz 2026-10-11, U04).
  await page.route("**/api/v1/companies/me/profile", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "company-1",
        user_id: "user-2",
        name: "Bar Ejemplo",
        logo_url: null,
        category: null,
        description: null,
        address: "Calle Falsa 123, Palermo",
        city: "Palermo, CABA",
        latitude: -34.5889,
        longitude: -58.4306,
        capacity: null,
        opening_hours: null,
        rating: 0,
        events_published: 0,
        on_time_payment_rate: 0,
        late_cancellations: 0,
      }),
    })
  );

  await mockLocales(page, { locales: [{ ...LOCAL, address: "Calle Falsa 123, Palermo", latitude: -34.5889, longitude: -58.4306 }] });
  await page.goto("/shifts/new");
  await abrirPalabras(page);

  await page
    .getByPlaceholder("Ej: necesito un mozo el sábado a la noche, se paga 45000")
    .fill("necesito un mozo el sábado a la noche, se paga 45000");
  // Esperar el request en vez de leer la variable justo después del click:
  // el click resuelve antes de que el fetch salga, y leerla en el acto era
  // una carrera que a veces daba null.
  await Promise.all([
    page.waitForRequest("**/api/v1/shifts/parse-text"),
    page.getByRole("button", { name: "Completarlo por mí" }).click(),
  ]);

  await expect.poll(() => parseRequestBody).not.toBeNull();
  expect((parseRequestBody as unknown as { text: string }).text).toContain("mozo");

  // El draft vino completo (puesto, horario y pago): salta directo a
  // «Publicar» (reporte real de Julieta: "no tiene sentido, en el paso uno ya
  // se bloquea"). Ahí el chequeo previo confirma lo precargado.
  await expect(page.getByRole("heading", { name: "¿Publicamos?" })).toBeAttached();
  await expect(page.getByTestId("pre-chequeo")).toContainText("Calle Falsa 123, Palermo");
  await expect(page.getByTestId("pre-chequeo")).toContainText("Mozo/a");
  await expect(page.getByTestId("pre-chequeo")).toContainText("$45.000");

  let publishedBody: Record<string, unknown> | null = null;
  await page.route("**/api/v1/shifts", (route) => {
    if (route.request().method() === "POST") {
      publishedBody = route.request().postDataJSON();
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: "shift-ai-1" }),
      });
    }
    return route.continue();
  });
  await page.route("**/api/v1/shifts/shift-ai-1/publish", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
  );

  // La misma carrera que con "Completar": el click resuelve antes de que
  // salga el POST, y leer `publishedBody` en el acto a veces daba null (pasó
  // en CI el 2026-10-09 y una vez en local). Se espera el request.
  // Lo cargó la IA: chequeo previo y doble confirmación (2026-12-19). Sin
  // «Está todo bien» no se publica, y «Publicar turno» pide confirmar.
  await expect(page.getByTestId("pre-chequeo")).toBeVisible();
  await expect(page.getByRole("button", { name: "Publicar turno" })).toBeDisabled();
  await page.getByRole("switch", { name: "Está todo bien" }).click();
  await page.getByRole("button", { name: "Publicar turno" }).click();
  expect(publishedBody).toBeNull();
  await Promise.all([
    page.waitForRequest(
      (req) => req.method() === "POST" && new URL(req.url()).pathname.endsWith("/api/v1/shifts")
    ),
    page.getByRole("button", { name: "Sí, publicar" }).click(),
  ]);

  // El turno publicado lleva el horario y el pago que vinieron del texto,
  // sin que el comercio los haya tenido que revisar paso por paso.
  await expect.poll(() => publishedBody).not.toBeNull();
  const body = publishedBody as unknown as {
    start_at: string;
    end_at: string;
    pay_amount: string;
    latitude: number;
    longitude: number;
  };
  expect(body.latitude).toBe(-34.5889);
  expect(body.longitude).toBe(-58.4306);
  expect(body.start_at).toContain(enDias(30, "20:00"));
  expect(body.end_at).toContain(enDias(31, "02:00"));
  expect(body.pay_amount).toBe("45000");
});

/**
 * Dictado por voz (pedido de Julieta: hablar el turno es más rápido que
 * tipearlo, "donde más se aprovecha" un asistente de IA). Web Speech API
 * nativa del navegador — Chromium headless expone el constructor aunque no
 * haya micrófono real, así que el botón aparece; no probamos la
 * transcripción en sí (requeriría audio real y permisos), sólo que el
 * botón está ahí y es clickeable sin romper la pantalla.
 */
test("el botón de dictado por voz aparece junto al textarea de descripción", async ({
  page,
}) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);

  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "user-2",
        email: "demo.palermo@staffya.com",
        full_name: "Comercio Demo",
        role: "employer",
        status: "activo",
        is_active: true,
        is_verified: true,
      }),
    })
  );

  await mockLocales(page, { locales: [{ ...LOCAL, address: "Calle Falsa 123, Palermo", latitude: -34.5889, longitude: -58.4306 }] });
  await page.goto("/shifts/new");
  await abrirPalabras(page);

  const micButton = page.getByRole("button", { name: "Dictar por voz" });
  await expect(micButton).toBeVisible();
  await micButton.click();
  // El textarea sigue ahí y sigue siendo editable a mano, dicte o no.
  await page
    .getByPlaceholder("Ej: necesito un mozo el sábado a la noche, se paga 45000")
    .fill("mozo el sábado");
});

/**
 * El dictado se ve mientras se habla y queda en el renglón para corregirlo
 * antes de «Completar» (Julieta, 2026-11-27: «por voz no lo toma bien»). Se
 * reemplaza el reconocimiento del navegador por uno de mentira que la prueba
 * maneja: así se prueban los tres momentos sin micrófono.
 */
async function conDictadoDeMentira(page: import("@playwright/test").Page) {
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
const COMERCIO = {
  id: "user-2",
  email: "demo.palermo@staffya.com",
  full_name: "Comercio Demo",
  role: "employer",
  status: "activo",
  is_active: true,
  is_verified: true,
};
async function abrirNuevoTurno(page: import("@playwright/test").Page) {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(COMERCIO) })
  );
  await mockLocales(page, { locales: [{ ...LOCAL, address: "Calle Falsa 123, Palermo", latitude: -34.5889, longitude: -58.4306 }] });
  await page.goto("/shifts/new");
  await abrirPalabras(page);
}
const abrirPalabras = (page: import("@playwright/test").Page) => page.locator("#turno-palabras button").click();
const decir = (page: import("@playwright/test").Page, tramos: { t: string; final: boolean }[]) =>
  page.evaluate((tramos) => {
    const r = (window as unknown as { __dictado: { onresult: (e: unknown) => void } }).__dictado;
    r.onresult({ results: tramos.map((x) => ({ 0: { transcript: x.t }, isFinal: x.final })) });
  }, tramos);

test("lo dictado se ve mientras se habla, queda en el renglón y pide revisarlo", async ({ page }) => {
  await conDictadoDeMentira(page);
  await abrirNuevoTurno(page);
  const renglon = page.getByPlaceholder("Ej: necesito un mozo el sábado a la noche, se paga 45000");

  await page.getByRole("button", { name: "Dictar por voz" }).click();
  await decir(page, [{ t: "necesito un mozo", final: false }]);
  // Todavía no está confirmado: se muestra aparte, no en el renglón.
  await expect(page.getByTestId("dictado-en-vivo")).toContainText("necesito un mozo");
  // Lo que se va dictando no se graba ni se mide (ADR-0044).
  await expect(page.getByTestId("dictado-en-vivo")).toHaveClass(/ph-no-capture/);
  await expect(renglon).toHaveValue("");

  await decir(page, [{ t: "necesito un mozo el sábado", final: true }]);
  await expect(renglon).toHaveValue("necesito un mozo el sábado");
  // Un segundo aviso con el mismo tramo no lo escribe dos veces.
  await decir(page, [
    { t: "necesito un mozo el sábado", final: true },
    { t: "se paga setenta", final: false },
  ]);
  await expect(renglon).toHaveValue("necesito un mozo el sábado");

  await page.getByRole("button", { name: "Detener dictado" }).click();
  await expect(page.getByTestId("dictado-revisar")).toHaveText(
    "Revisá lo que escuchamos y corregilo si hace falta."
  );
  // Al corregirlo a mano, el recordatorio se va.
  await renglon.fill("necesito un mozo el sábado, se paga 70000");
  await expect(page.getByTestId("dictado-revisar")).toHaveCount(0);
});

test("si el micrófono no tiene permiso o no se oye nada, la pantalla lo dice", async ({ page }) => {
  await conDictadoDeMentira(page);
  await abrirNuevoTurno(page);
  const fallar = (motivo: string) =>
    page.evaluate((motivo) => {
      (window as unknown as { __dictado: { onerror: (e: unknown) => void } }).__dictado.onerror({
        error: motivo,
      });
    }, motivo);

  await page.getByRole("button", { name: "Dictar por voz" }).click();
  await fallar("not-allowed");
  await expect(page.getByTestId("dictado-error")).toContainText("No tenemos permiso para usar el micrófono");
  await expect(page.getByRole("button", { name: "Dictar por voz" })).toBeVisible();

  await page.getByRole("button", { name: "Dictar por voz" }).click();
  // Al volver a intentar, el error anterior se limpia.
  await expect(page.getByTestId("dictado-error")).toHaveCount(0);
  await fallar("no-speech");
  await expect(page.getByTestId("dictado-error")).toContainText("No te escuchamos");
});

// U061: el wizard salta de paso al completar con IA, y «Me falta saber…» se
// quedaba en el paso 0, fuera de vista. Ahora se muestra en el paso donde cae.
test("«Me falta saber…» se ve en el paso al que salta el asistente", async ({ page }) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "user-2",
        email: "demo.palermo@staffya.com",
        full_name: "Comercio Demo",
        role: "employer",
        status: "activo",
        is_active: true,
        is_verified: true,
      }),
    })
  );
  await page.route("**/api/v1/shifts/parse-text", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        position: "mozo",
        start_at: null,
        end_at: null,
        pay_amount: null,
        urgent: false,
        meal: false,
        tips: false,
        dress_code: null,
        missing: ["el horario", "cuánto se paga"],
      }),
    })
  );
  await mockLocales(page, { locales: [{ ...LOCAL, address: "Calle Falsa 123, Palermo", latitude: -34.5889, longitude: -58.4306 }] });
  await page.goto("/shifts/new");
  await abrirPalabras(page);
  await page.getByPlaceholder("Ej: necesito un mozo el sábado a la noche, se paga 45000").fill("necesito un mozo");
  await page.getByRole("button", { name: "Completarlo por mí" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Me falta saber el horario, cuánto se paga.")).toBeVisible();
  // Al completar a mano lo que faltaba, el aviso se apaga.
  await ponerHorario(page, enDias(30, "20:00"), enDias(31, "02:00"));
  await ponerPago(page, "45000");
  await expect(page.getByText("Me falta saber el horario, cuánto se paga.")).toHaveCount(0);
});
