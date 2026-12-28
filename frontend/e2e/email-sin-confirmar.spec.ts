import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * El email sin confirmar, adentro de la app (2026-12-19): una banda arriba con
 * «Reenviar mail» mientras falte confirmar, y cuando el servidor frena
 * postularse (403 `email_not_confirmed`) un aviso con el mismo botón en vez
 * del error de siempre. No se borra ninguna cuenta.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

const ANA = {
  id: "user-1",
  email: "ana.mozo@correo.com",
  full_name: "Ana Mozo",
  role: "worker",
  status: "activo",
  is_active: true,
  is_verified: false,
  email_confirmation_required: true,
};

const TURNO = {
  id: "shift-1",
  company_id: "company-1",
  position: "mozo",
  quantity: 1,
  start_at: "2027-07-10T20:00:00-03:00",
  end_at: "2027-07-10T23:00:00-03:00",
  pay_amount: "15000",
  currency: "ARS",
  tips: true,
  dress_code: null,
  urgent: false,
  address: null,
  city: "Palermo, CABA",
  latitude: -34.5875,
  longitude: -58.4257,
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
  created_at: "2026-07-01T12:00:00-03:00",
  company_name: "Bar Demo Palermo",
  company_logo_url: null,
};

const PERFIL = {
  id: "profile-1",
  user_id: "user-1",
  full_name: "Ana Mozo",
  photo_url: null,
  birth_date: null,
  age: null,
  city: "Palermo, CABA",
  bio: null,
  latitude: -34.5875,
  longitude: -58.4257,
  skills: ["mozo"],
  years_experience: 2,
  languages: [],
  certifications: [],
  cv_url: null,
  is_available: true,
  rating: 4.8,
  events_completed: 10,
  punctuality_rate: 0.95,
  cancellations: 0,
  badges: [],
  level: "plata",
};

async function preparar(page: Page, cuenta: Record<string, unknown>) {
  await skipSplash(page);
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(cuenta)));
  await page.route("**/api/v1/shifts/feed", (r) => r.fulfill(json([TURNO])));
  await page.route("**/api/v1/applications/mine", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/workers/me/profile", (r) => r.fulfill(json(PERFIL)));
}

for (const tema of ["light", "dark"] as const) {
  test(`la banda de «confirmá tu email» con Reenviar mail (${tema})`, async ({ page }) => {
    await setTheme(page, tema);
    await preparar(page, ANA);
    // Con la sesión (la marca de la app) y sin dirección: el servidor lo manda
    // a la de la cuenta que entró.
    let pedido: { conSesion: boolean; cuerpo: string | null } | null = null;
    await page.route("**/api/v1/auth/me/resend-verification", (r) => {
      pedido = { conSesion: r.request().headers()["x-oido-app"] === "1", cuerpo: r.request().postData() };
      return r.fulfill(json({ ok: true }, 202));
    });

    await page.goto("/feed");
    const banda = page.getByTestId("banda-email-sin-confirmar");
    await expect(banda).toContainText("Confirmá tu email para postularte.");
    await expect(banda).toContainText("ana.mozo@correo.com");
    await expect(page.getByTestId("feed-hero-card")).toContainText("Bar Demo Palermo");
    // No ensancha la página en el celular.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    if (process.env.CAPTURAS_MAIL) {
      await page.screenshot({ path: `${process.env.CAPTURAS_MAIL}/banda-${tema}.png` });
    }

    await banda.getByRole("button", { name: "Reenviar mail" }).click();
    await expect(page.getByTestId("banda-email-pedido")).toContainText("Lo pedimos.");
    expect(pedido).toEqual({ conSesion: true, cuerpo: null });
    if (process.env.CAPTURAS_MAIL) {
      await page.screenshot({ path: `${process.env.CAPTURAS_MAIL}/banda-pedido-${tema}.png` });
    }
  });
}

for (const tema of ["light", "dark"] as const) {
  test(`si el pedido falla, la banda lo dice y no afirma «Lo pedimos» (${tema})`, async ({ page }) => {
    await setTheme(page, tema);
    await preparar(page, ANA);
    await page.route("**/api/v1/auth/me/resend-verification", (r) => r.fulfill(json({ detail: "No se pudo" }, 403)));

    await page.goto("/feed");
    const banda = page.getByTestId("banda-email-sin-confirmar");
    await banda.getByRole("button", { name: "Reenviar mail" }).click();
    await expect(banda.getByRole("alert")).toHaveText("No pudimos pedir el mail. Probá de nuevo en un rato.");
    await expect(page.getByTestId("banda-email-pedido")).toHaveCount(0);
    await expect(banda.getByRole("button", { name: "Reenviar mail" })).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    if (process.env.CAPTURAS_MAIL) {
      await page.screenshot({ path: `${process.env.CAPTURAS_MAIL}/banda-fallo-${tema}.png` });
    }
  });
}

test("con el email confirmado no hay banda", async ({ page }) => {
  await preparar(page, { ...ANA, is_verified: true, email_confirmation_required: false });
  await page.goto("/feed");
  await expect(page.getByTestId("feed-hero-card")).toContainText("Bar Demo Palermo");
  await expect(page.getByTestId("banda-email-sin-confirmar")).toHaveCount(0);
});

for (const tema of ["light", "dark"] as const) {
  test(`postularse sin confirmar abre el aviso con Reenviar mail, no un error (${tema})`, async ({ page }) => {
    await setTheme(page, tema);
    await preparar(page, ANA);
    await page.route("**/api/v1/applications/shifts/shift-1", (r) =>
      r.fulfill(
        json(
          {
            detail: {
              code: "email_not_confirmed",
              message: "Confirmá tu email para seguir. Te mandamos un mail con el enlace; si no lo encontrás, pedilo de nuevo.",
            },
          },
          403
        )
      )
    );
    let reenvios = 0;
    await page.route("**/api/v1/auth/me/resend-verification", (r) => {
      reenvios += 1;
      return r.fulfill(json({ ok: true }, 202));
    });

    await page.goto("/feed");
    await page.getByRole("button", { name: /Descubrir rápido/ }).click();
    const mazo = page.getByRole("dialog", { name: "Descubrir rápido" });
    await expect(mazo).toBeVisible();
    await mazo.getByRole("button", { name: /Postularme/ }).first().click();

    const aviso = page.getByRole("dialog", { name: "Confirmá tu email" });
    await expect(aviso).toContainText("Para postularte primero tenés que confirmar tu email.");
    await expect(aviso).toContainText("ana.mozo@correo.com");
    // El error de siempre no aparece además del aviso.
    await expect(page.getByText("No se pudo enviar tu postulación")).toHaveCount(0);
    if (process.env.CAPTURAS_MAIL) {
      await page.waitForTimeout(700); // que termine de entrar el diálogo
      await page.screenshot({ path: `${process.env.CAPTURAS_MAIL}/aviso-${tema}.png` });
    }

    await aviso.getByRole("button", { name: "Reenviar mail" }).click();
    await expect(page.getByTestId("aviso-email-pedido")).toContainText("Lo pedimos.");
    expect(reenvios).toBe(1);
    await aviso.getByRole("button", { name: "Cerrar" }).click();
    await expect(aviso).toHaveCount(0);
  });
}

// Con la sesión el servidor dice qué pasó con el pedido (auditoría previa a
// la beta, X13): si un freno no dejó salir nada, la banda no dice «Lo
// pedimos»; dice desde cuándo se puede pedir otro y deja el botón.
for (const tema of ["light", "dark"] as const) {
  test(`si ya salió un mail hace poco, la banda lo dice con la hora y no afirma «Lo pedimos» (${tema})`, async ({ page }) => {
    await setTheme(page, tema);
    await preparar(page, ANA);
    await page.route("**/api/v1/auth/me/resend-verification", (r) =>
      r.fulfill(json({ outcome: "too_soon", retry_at: "2026-12-28T17:35:00Z" }, 202))
    );

    await page.goto("/feed");
    const banda = page.getByTestId("banda-email-sin-confirmar");
    await banda.getByRole("button", { name: "Reenviar mail" }).click();
    await expect(page.getByTestId("banda-email-aviso")).toHaveText(
      "Ya te mandamos uno hace unos minutos. Revisá tu correo y el spam; podés pedir otro a las 14:35."
    );
    await expect(page.getByTestId("banda-email-pedido")).toHaveCount(0);
    await expect(banda.getByRole("button", { name: "Reenviar mail" })).toBeEnabled();
    // No ensancha la página en el celular.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: `test-results/banda-hace-poco-${tema}.png` });
  });
}

test("con el tope del día la banda dice cuándo se libera", async ({ page }) => {
  await preparar(page, ANA);
  const liberado = new Date(Date.now() + 20 * 3_600_000).toISOString();
  await page.route("**/api/v1/auth/me/resend-verification", (r) =>
    r.fulfill(json({ outcome: "daily_cap", retry_at: liberado }, 202))
  );

  await page.goto("/feed");
  await page.getByTestId("banda-email-sin-confirmar").getByRole("button", { name: "Reenviar mail" }).click();
  await expect(page.getByTestId("banda-email-aviso")).toContainText(
    /Ya pediste varios mails hoy\. Buscá el último en tu correo y en el spam\. Podés pedir otro (hoy|mañana) a las \d\d:\d\d\./
  );
  await expect(page.getByTestId("banda-email-pedido")).toHaveCount(0);
});
