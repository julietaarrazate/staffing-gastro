import { test, expect, type Page } from "@playwright/test";
import { deContrato } from "./contrato";
import { blockExternalHosts, injectSession, mockEmptyNotifications, mockWsTicket, skipSplash } from "./mocks";

/** Lo que falta verificar (ADR-0063 y ADR-0065): la línea de «Tus locales» del
 *  comercio y el botón «Recordarle» de la ficha de quien trabaja. */

const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

async function base(page: Page, sesion: "auth_me_employer" | "auth_me_admin") {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockWsTicket(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(deContrato(sesion))));
  await page.route("**/api/v1/auth/2fa", (r) => r.fulfill(json({ enabled: true, enabled_at: null, recovery_codes_left: 8 })));
}

const local = (id: string, name: string, status: string) => ({
  id,
  name,
  address: "Thames 1810",
  city: `${name}, CABA`,
  latitude: -34.587,
  longitude: -58.43,
  is_main: id === "l1",
  status,
  rejection_reason: null,
});

async function comercio(page: Page, constancia: string | null) {
  await base(page, "auth_me_employer");
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json(deContrato("perfil_comercio"))));
  await page.route("**/api/v1/companies/me/locations**", (r) =>
    r.fulfill(json([local("l1", "Palermo", "en_revision"), local("l2", "Chacarita", "validado")]))
  );
  await page.route("**/api/v1/identity/me", (r) =>
    r.fulfill(
      json({
        user_id: "u",
        assurance_level: "L0",
        identidad_verificada: false,
        claims: constancia ? [{ claim_type: "negocio_verificado", status: constancia }] : [],
      })
    )
  );
}

const falta = (page: Page) => page.getByTestId("falta-constancia");

test("«Tus locales» dice que falta subir la constancia y lleva a donde se sube", async ({ page }) => {
  await comercio(page, null);
  await page.goto("/profile/locales");
  // Sólo en el local en revisión.
  await expect(falta(page)).toHaveCount(1);
  await expect(falta(page)).toHaveText("Falta subir tu constancia");
  expect((await falta(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await falta(page).click();
  await expect(page).toHaveURL("/profile#verificacion");
  await expect(page.locator("#verificacion")).toBeInViewport();
});

test("con la constancia subida dice que se está revisando", async ({ page }) => {
  await comercio(page, "pendiente");
  await page.goto("/profile/locales");
  await expect(falta(page)).toHaveText("Estamos revisando tu constancia");
});

test("con el negocio verificado no dice nada", async ({ page }) => {
  await comercio(page, "verificada");
  const identidad = page.waitForResponse("**/api/v1/identity/me");
  await page.goto("/profile/locales");
  await identidad;
  await expect(page.getByTestId("local")).toHaveCount(2);
  await expect(falta(page)).toHaveCount(0);
});

// --- La ficha ---

const PERSONA = {
  id: "u-ana",
  email: "ana.mozo@mail.com",
  full_name: "Ana Mozo",
  role: "worker",
  status: "active",
  is_verified: true,
  created_at: "2026-09-01T12:00:00Z",
  photo_url: null,
};

async function ficha(
  page: Page,
  { identidad = "no_presentada", email = "enviado", yaRecordada = false, compartida = false } = {}
) {
  let recordada = yaRecordada;
  const mandado: string[] = [];
  await base(page, "auth_me_admin");
  const fechas = () =>
    recordada
      ? { identity_reminded_at: "2027-01-02T15:00:00Z", identity_remind_after: "2099-01-05T15:00:00Z" }
      : { identity_reminded_at: null, identity_remind_after: null };
  await page.route("**/api/v1/admin/users/u-ana", (r) =>
    r.fulfill(
      json({
        user: { ...PERSONA, is_verified: email !== "sin_confirmar" },
        worker: null,
        company: null,
        recent_shifts: [],
        tickets: [],
        identity_status: identidad,
        shared_account: compartida,
        ...fechas(),
      })
    )
  );
  await page.route("**/api/v1/identity/claims/document/u-ana/remind", (r) => {
    mandado.push(r.request().method());
    recordada = true;
    return r.fulfill(json({ sent: email === "enviado", email }, 202));
  });
  await page.goto("/admin/personas/u-ana");
  await expect(page.getByRole("heading", { name: "Ana Mozo" })).toBeVisible();
  return mandado;
}

const boton = (page: Page) => page.getByRole("button", { name: "Recordarle" });

for (const caso of [
  { email: "apagado", dice: "Le dejamos un aviso en la app" },
  { email: "enviado", dice: "Le dejamos un aviso en la app y le mandamos un mail" },
  { email: "sin_confirmar", dice: "No tiene el mail confirmado: le quedó el aviso en la app" },
  { email: "sin_cupo", dice: "Hoy no hay cupo de mails: le quedó el aviso en la app" },
]) {
  test(`«Recordarle» (${caso.email}) dice qué pasó y queda apagado`, async ({ page }) => {
    const mandado = await ficha(page, { email: caso.email });
    await boton(page).click();
    await expect(page.getByTestId("nota-recordatorio")).toContainText(caso.dice);
    await expect(page.getByTestId("nota-recordatorio")).toContainText("Le recordaste el 2/1");
    await expect(boton(page)).toBeDisabled();
    expect(mandado).toEqual(["POST"]);
  });
}

test("si ya se le recordó hace poco, el botón llega apagado con la fecha", async ({ page }) => {
  await ficha(page, { yaRecordada: true });
  await expect(page.getByText("Le recordaste el 2/1")).toBeVisible();
  await expect(boton(page)).toBeDisabled();
});

for (const identidad of ["verificada", "pendiente"]) {
  test(`con la identidad ${identidad} no hay «Recordarle»`, async ({ page }) => {
    await ficha(page, { identidad });
    await expect(boton(page)).toHaveCount(0);
  });
}

test("a una cuenta compartida (invitado o de prueba) no hay «Recordarle»", async ({ page }) => {
  await ficha(page, { compartida: true });
  await expect(page.getByRole("button", { name: "Suspender" })).toBeVisible();
  await expect(boton(page)).toHaveCount(0);
});
