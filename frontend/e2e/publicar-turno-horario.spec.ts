import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, enDias, injectSession, isoEnDias, mockEmptyNotifications, skipSplash, elegirPuesto } from "./mocks";
import { armar, elegirBarrio, seguir } from "./evento-pasos";
import { elegirDia, hastaPublicarTurno, hoja, mockLocales, ponerHoras, ponerPago } from "./turno-pasos";

/**
 * G14 (U055, U056, U060): el horario de un turno nuevo.
 *
 * Inicio no pasado (tolerancia de 5 minutos), duración de 1 a 16 horas, fin de
 * «21:00 a 02:00» tomado como día siguiente y dicho, «Seguir» que explica por
 * qué está gris, resumen con fecha y horario también en el celular y
 * «Duplicar» con el día ya corrido. La misma regla vive en el servidor
 * (`shift/domain/schedule.py`).
 */

async function prepararSesion(page: Page) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "user-1",
        email: "comercio@oido.test",
        full_name: "Bar La Esquina",
        role: "employer",
        status: "activo",
        is_active: true,
        is_verified: true,
      }),
    })
  );
  await page.route("**/api/v1/companies/me/profile", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "no" }) })
  );
}

/** «El turno» con puesto y pago puestos: falta el día y el horario. */
async function conPuestoYPago(page: Page) {
  await prepararSesion(page);
  await mockLocales(page);
  await page.goto("/shifts/new");
  await elegirPuesto(page);
  await ponerPago(page, "15000");
}

const botonSeguir = (page: Page) => page.getByRole("button", { name: "Seguir", exact: true });
const motivo = (page: Page) => page.getByTestId("motivo-continuar");
const horarioDelTurno = (page: Page) => page.locator("#turno-horario");
const diaEn = (dias: number) => enDias(dias).slice(0, 10);

test("«Seguir» dice qué falta mientras no hay horario", async ({ page }) => {
  await conPuestoYPago(page);
  await expect(botonSeguir(page)).toHaveAttribute("aria-disabled", "true");
  await expect(motivo(page)).toHaveText("Tocá el día para seguir.");

  await elegirDia(page, diaEn(3));
  await expect(motivo(page)).toHaveText("Elegí el horario para seguir.");

  await ponerHoras(page, "20:00", "23:00");
  await expect(botonSeguir(page)).toBeEnabled();
  await expect(motivo(page)).toHaveCount(0);
});

test("un inicio que ya pasó se explica al lado del horario", async ({ page }) => {
  // A media tarde: «hoy a las 10» ya pasó. Los días anteriores el almanaque no los deja tocar.
  await page.clock.setFixedTime(new Date("2027-03-01T15:00:00-03:00"));
  await conPuestoYPago(page);
  await elegirDia(page, "2027-03-01");
  await ponerHoras(page, "10:00", "13:00");
  await expect(horarioDelTurno(page)).toContainText("Ese inicio ya pasó. Elegí un horario desde ahora en adelante.");
  await expect(botonSeguir(page)).toHaveAttribute("aria-disabled", "true");
  await expect(motivo(page)).toHaveText("Corregí el horario para seguir.");
});

test("un turno de menos de 1 hora o de más de 16 se explica", async ({ page }) => {
  await conPuestoYPago(page);
  await elegirDia(page, diaEn(3));
  await ponerHoras(page, "20:00", "20:30");
  await expect(horarioDelTurno(page)).toContainText("Un turno dura al menos 1 hora.");

  await ponerHoras(page, "20:00", "19:00");
  await expect(horarioDelTurno(page)).toContainText("Un turno dura hasta 16 horas");
  await expect(botonSeguir(page)).toHaveAttribute("aria-disabled", "true");

  await ponerHoras(page, "20:00", "12:00");
  await expect(botonSeguir(page)).toBeEnabled();
});

test("«de 21:00 a 02:00» termina al día siguiente y lo dice", async ({ page }) => {
  await conPuestoYPago(page);
  await elegirDia(page, diaEn(3));
  await ponerHoras(page, "21:00", "02:00");
  await expect(horarioDelTurno(page)).toContainText("21:00 → 02:00 · 5 h");
  await expect(horarioDelTurno(page)).toContainText("Termina al día siguiente");
  await horarioDelTurno(page).getByRole("button").click();
  await expect(hoja(page, "Horario").getByText(/Termina el \S+ \d+ de \S+/)).toBeVisible();
});

test("el resumen del último paso dice fecha y horario en el celular, y se publica el fin del día siguiente", async ({
  page,
}) => {
  await prepararSesion(page);
  await mockLocales(page);
  let cuerpo: { start_at: string; end_at: string } | null = null;
  await page.route("**/api/v1/shifts", (route) => {
    if (route.request().method() === "POST") {
      cuerpo = route.request().postDataJSON();
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: "s-1" }) });
    }
    return route.continue();
  });
  await page.route("**/api/v1/shifts/s-1/publish", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
  );
  await page.goto("/shifts/new");
  await hastaPublicarTurno(page, { inicio: enDias(3, "21:00"), fin: enDias(4, "02:00") });
  // 390 px: el resumen del costado (lg+) no se ve, la comanda sí.
  await expect(page.getByTestId("tu-turno")).toContainText("21:00 → 02:00");
  await expect(page.getByTestId("tu-turno")).toContainText(/Termina el \S+ \d+/);
  await page.getByRole("button", { name: "Publicar turno" }).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();
  expect(cuerpo!.start_at).toBe(isoEnDias(3, "21:00"));
  expect(cuerpo!.end_at).toBe(isoEnDias(4, "02:00"));
});

test("duplicar trae todo puesto, con la fecha corrida a una semana que no pasó", async ({ page }) => {
  await prepararSesion(page);
  await mockLocales(page);
  await page.route("**/api/v1/shifts/orig-1", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "orig-1",
        position: "mozo",
        quantity: 1,
        start_at: isoEnDias(-20, "20:00"),
        end_at: isoEnDias(-20, "23:00"),
        pay_amount: "30000",
        tips: true,
        meal: false,
        urgent: false,
        dress_code: null,
        location_id: "local-1",
      }),
    })
  );
  await page.goto("/shifts/new?duplicate=orig-1");
  await expect(page.locator("#turno-horario")).toContainText("20:00 → 23:00");
  await expect(page.locator("#turno-pago")).toContainText("$30.000");
  await expect(page.getByText("Ese inicio ya pasó.")).toHaveCount(0);
  await expect(botonSeguir(page)).toBeEnabled();
});

test("evento: «Publicar evento» gris dice qué falta", async ({ page }) => {
  await prepararSesion(page);
  await page.goto("/shifts/new-event");
  await expect(page.getByRole("button", { name: "Seguir" })).toBeDisabled();
  await expect(page.getByTestId("motivo-continuar")).toHaveText("Elegí el día del evento para seguir.");
  await armar(page);
  await elegirBarrio(page, "Palermo");
  await seguir(page);
  await expect(page.getByRole("button", { name: "Publicar evento" })).toBeDisabled();
  await expect(page.getByTestId("motivo-publicar")).toHaveText("Escribí el nombre del evento para publicar.");
});
