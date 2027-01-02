import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * Corregir un mail mal escrito (auditoría antes de la beta, X1). Quien
 * escribía `gmial.com` al registrarse creaba la cuenta, el mail de
 * confirmación salía a una dirección que no existe y no tenía cómo
 * arreglarlo. Ahora: el registro sugiere el dominio bien escrito, y con la
 * cuenta ya creada la dirección de la banda se toca y se corrige en una hoja,
 * con la contraseña.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

const MAL = "ana.mozo@gmial.com";
const BIEN = "ana.mozo@gmail.com";

const ANA = {
  id: "user-1",
  email: MAL,
  full_name: "Ana Mozo",
  role: "worker",
  status: "activo",
  is_active: true,
  is_verified: false,
  email_confirmation_required: true,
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

/** La app con la sesión de Ana. `/auth/me` contesta lo que haya en `cuenta.actual`. */
async function preparar(page: Page) {
  const cuenta = { actual: { ...ANA } as Record<string, unknown> };
  await skipSplash(page);
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(cuenta.actual)));
  await page.route("**/api/v1/shifts/feed", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/applications/mine*", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/workers/me/profile", (r) => r.fulfill(json(PERFIL)));
  return cuenta;
}

for (const tema of ["light", "dark"] as const) {
  test(`la dirección de la banda se toca, se corrige en la hoja y el mail sale a la nueva (${tema})`, async ({
    page,
  }) => {
    await setTheme(page, tema);
    const cuenta = await preparar(page);
    let pedido: { conSesion: boolean; cuerpo: unknown } | null = null;
    await page.route("**/api/v1/auth/me/email", (r) => {
      pedido = { conSesion: r.request().headers()["x-oido-app"] === "1", cuerpo: r.request().postDataJSON() };
      cuenta.actual = { ...cuenta.actual, email: BIEN };
      return r.fulfill(json({ email: BIEN, mail_sent: true }));
    });

    await page.goto("/feed");
    const banda = page.getByTestId("banda-email-sin-confirmar");
    await expect(banda).toContainText(MAL);
    // La dirección va adentro de la frase, con su lápiz: no suma un botón aparte.
    const direccion = banda.getByRole("button", { name: `Corregir la dirección ${MAL}` });
    await expect(direccion).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    if (process.env.CAPTURAS_MAIL) {
      await page.screenshot({ path: `${process.env.CAPTURAS_MAIL}/corregir-banda-${tema}.png` });
    }

    await direccion.click();
    const hoja = page.getByRole("dialog", { name: "Corregí tu email" });
    await expect(hoja).toContainText("Te mandamos el mail para confirmar a la dirección nueva.");
    await expect(hoja.getByLabel("Email", { exact: true })).toHaveValue(MAL);
    await expect(hoja).toContainText("Así sabemos que sos vos.");
    // La hoja sube con una animación: entera a la vista antes de seguir.
    // El botón tiene que quedar entero adentro de la pantalla, sin deslizar.
    const guardar = hoja.getByRole("button", { name: "Guardar y mandar el mail" });
    await expect(guardar).toBeInViewport({ ratio: 1 });
    if (process.env.CAPTURAS_MAIL) {
      await page.screenshot({ path: `${process.env.CAPTURAS_MAIL}/corregir-hoja-${tema}.png` });
    }

    // Sin cambiar la dirección no se pide nada: se dice qué falta.
    await hoja.getByLabel("Tu contraseña", { exact: true }).fill("la-clave-de-ana");
    await hoja.getByRole("button", { name: "Guardar y mandar el mail" }).click();
    await expect(hoja.getByRole("alert")).toHaveText("Es la dirección que ya tenías. Escribí la correcta.");
    expect(pedido).toBeNull();

    // Con el error a la vista, el nombre del campo lo incluye («Email Es la
    // dirección que ya tenías…»): se busca por cómo empieza.
    await hoja.getByRole("textbox", { name: /^Email/ }).fill(BIEN);
    await hoja.getByRole("button", { name: "Guardar y mandar el mail" }).click();

    await expect(hoja).toHaveCount(0);
    expect(pedido).toEqual({ conSesion: true, cuerpo: { email: BIEN, password: "la-clave-de-ana" } });
    await expect(page.getByTestId("banda-email-corregido")).toHaveText("Listo. Salió a la dirección nueva.");
    // La banda muestra la dirección nueva, que sigue sin confirmar.
    await expect(banda).toContainText(BIEN);
    await expect(banda).not.toContainText(MAL);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    if (process.env.CAPTURAS_MAIL) {
      await page.screenshot({ path: `${process.env.CAPTURAS_MAIL}/corregir-listo-${tema}.png` });
    }
  });
}

test("si la dirección ya tiene una cuenta, la hoja lo dice y queda abierta", async ({ page }) => {
  await preparar(page);
  await page.route("**/api/v1/auth/me/email", (r) =>
    r.fulfill(json({ detail: "Esa dirección ya tiene una cuenta." }, 409))
  );

  await page.goto("/feed");
  await page.getByTestId("banda-email-corregir").click();
  const hoja = page.getByRole("dialog", { name: "Corregí tu email" });
  await hoja.getByLabel("Email", { exact: true }).fill(BIEN);
  await hoja.getByLabel("Tu contraseña", { exact: true }).fill("la-clave-de-ana");
  await hoja.getByRole("button", { name: "Guardar y mandar el mail" }).click();

  await expect(page.getByTestId("corregir-email-error")).toHaveText("Esa dirección ya tiene una cuenta.");
  await expect(hoja).toBeVisible();
  await expect(page.getByTestId("banda-email-sin-confirmar")).toContainText(MAL);
  await expect(page.getByTestId("banda-email-corregido")).toHaveCount(0);
});

test("si el mail a la dirección nueva no pudo salir, la banda no dice «salió»", async ({ page }) => {
  const cuenta = await preparar(page);
  await page.route("**/api/v1/auth/me/email", (r) => {
    cuenta.actual = { ...cuenta.actual, email: BIEN };
    return r.fulfill(json({ email: BIEN, mail_sent: false }));
  });

  await page.goto("/feed");
  await page.getByTestId("banda-email-corregir").click();
  const hoja = page.getByRole("dialog", { name: "Corregí tu email" });
  await hoja.getByLabel("Email", { exact: true }).fill(BIEN);
  await hoja.getByLabel("Tu contraseña", { exact: true }).fill("la-clave-de-ana");
  await hoja.getByRole("button", { name: "Guardar y mandar el mail" }).click();

  await expect(page.getByTestId("banda-email-corregido")).toHaveText(
    "Guardamos la dirección nueva, pero el mail no pudo salir. Pedilo de nuevo en un rato."
  );
  // Queda «Reenviar mail» para pedirlo.
  await expect(page.getByTestId("banda-email-sin-confirmar").getByRole("button", { name: "Reenviar mail" })).toBeEnabled();
});

test("con el email confirmado no hay dirección para corregir", async ({ page }) => {
  const cuenta = await preparar(page);
  cuenta.actual = { ...ANA, is_verified: true, email_confirmation_required: false };
  await page.goto("/feed");
  await expect(page.getByRole("heading").first()).toBeVisible();
  await expect(page.getByTestId("banda-email-sin-confirmar")).toHaveCount(0);
  await expect(page.getByTestId("banda-email-corregir")).toHaveCount(0);
});

for (const tema of ["light", "dark"] as const) {
  test(`el registro sugiere el dominio bien escrito y «Corregir» lo reemplaza (${tema})`, async ({ page }) => {
    await setTheme(page, tema);
    await blockExternalHosts(page);
    await skipSplash(page);
    await page.goto("/register?rol=trabajador");
    const email = page.getByLabel("Email", { exact: true });
    const sugerencia = page.getByTestId("sugerencia-mail");

    // Mientras se escribe no dice nada: recién al salir del campo.
    await email.fill(MAL);
    await expect(sugerencia).toHaveCount(0);
    await email.blur();
    await expect(sugerencia).toContainText(`¿Quisiste decir ${BIEN}?`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    if (process.env.CAPTURAS_MAIL) {
      await sugerencia.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.CAPTURAS_MAIL}/registro-sugerencia-${tema}.png` });
    }

    await sugerencia.getByRole("button", { name: "Corregir" }).click();
    await expect(email).toHaveValue(BIEN);
    await expect(sugerencia).toHaveCount(0);
  });
}

test("el registro no sugiere nada con una dirección bien escrita ni frena con una rara", async ({ page }) => {
  await blockExternalHosts(page);
  await skipSplash(page);
  await page.goto("/register?rol=trabajador");
  const email = page.getByLabel("Email", { exact: true });
  const sugerencia = page.getByTestId("sugerencia-mail");

  await email.fill(BIEN);
  await email.blur();
  await expect(sugerencia).toHaveCount(0);

  // Quien no toca «Corregir» sigue con lo que escribió: avisa, no frena.
  await email.fill(MAL);
  await email.blur();
  await expect(sugerencia).toBeVisible();
  await expect(email).toHaveValue(MAL);
  // Al volver a escribir, la sugerencia se va.
  await email.fill("ana.mozo@gmial.co");
  await expect(sugerencia).toHaveCount(0);
});
