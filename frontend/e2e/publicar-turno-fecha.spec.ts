import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";
import { ponerHorario, seguir, sumarPuesto } from "./evento-pasos";
import { elegirDia, mockLocales, ponerHoras, renglonDelDia } from "./turno-pasos";

/**
 * El día y la hora de «Publicar turno» (2026-09-16).
 *
 * Dos cosas que Julieta reportó probando la app real, y que ningún test veía:
 *
 *  1. **"En el modo oscuro cuando ponés la hora no se ve."** Se mide el
 *     contraste real de lo elegido, en los dos temas.
 *  2. **"Debería salir un calendario, así te asegurás bien el día."** El día se
 *     toca en un almanaque y queda dicho en palabras, con el de la semana.
 */

const EMPLOYER = {
  id: "user-1",
  email: "comercio@oido.test",
  full_name: "Bar La Esquina",
  role: "employer",
  status: "activo",
  is_active: true,
  is_verified: true,
};

async function irAlPasoCuando(page: Page, tema: "light" | "dark") {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
      : route.continue()
  );
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(EMPLOYER),
    })
  );
  // Reloj fijo: el formulario rechaza un inicio que ya pasó (G14), y los días en
  // palabras de abajo son de una fecha concreta.
  await page.clock.setFixedTime(new Date("2026-09-01T12:00:00-03:00"));
  await mockLocales(page);
  await page.goto("/shifts/new");
  await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), tema);
}

/** Contraste WCAG entre dos colores `rgb(...)` ya computados. */
function contraste(a: string, b: string): number {
  const luz = (css: string) => {
    const [r, g, bl] = css.match(/\d+/g)!.slice(0, 3).map(Number);
    const c = [r, g, bl].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [l1, l2] = [luz(a), luz(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

for (const tema of ["light", "dark"] as const) {
  test(`la fecha elegida se lee en tema ${tema}`, async ({ page }) => {
    await irAlPasoCuando(page, tema);
    await elegirDia(page, "2026-09-19");

    const medidas = await renglonDelDia(page).evaluate((boton) => {
      const fondoDe = (e: Element | null): string => {
        if (!e) return "rgb(255, 255, 255)";
        const fondo = getComputedStyle(e).backgroundColor;
        return fondo === "rgba(0, 0, 0, 0)" ? fondoDe(e.parentElement) : fondo;
      };
      return [...boton.querySelectorAll("span")]
        .filter((s) => s.childElementCount === 0 && s.textContent?.trim())
        .map((s) => ({ texto: s.textContent, color: getComputedStyle(s).color, fondo: fondoDe(s) }));
    });
    expect(medidas.length).toBeGreaterThan(0);
    for (const m of medidas) {
      // 4.5:1 es el mínimo AA para texto normal.
      expect(contraste(m.color, m.fondo), `${tema}: «${m.texto}» ${m.color} sobre ${m.fondo}`).toBeGreaterThan(4.5);
    }
  });
}

test("el día elegido y el de salida se dicen en palabras, no sólo en números", async ({ page }) => {
  await irAlPasoCuando(page, "light");
  await elegirDia(page, "2026-09-19");
  await ponerHoras(page, "21:00", "04:00");

  // El 19/09/2026 es sábado y el 20 domingo: el nombre del día es el dato que
  // evita el error, porque nadie piensa "el 19" — piensa "el sábado".
  await expect(renglonDelDia(page)).toContainText(/sábado 19 de septiembre/i);
  await expect(page.locator("#turno-horario")).toContainText("Termina al día siguiente");
  // Y la duración derivada.
  await expect(page.locator("#turno-horario")).toContainText("7 h");
  await page.locator("#turno-horario button").click();
  await expect(page.getByRole("dialog", { name: "Horario" })).toContainText(/Termina el domingo 20 de septiembre/i);
});

test("sin fecha elegida no se inventa ningún día", async ({ page }) => {
  await irAlPasoCuando(page, "light");
  await expect(page.locator("#turno-horario")).toContainText("Elegí el horario");
  await expect(page.getByText(/invalid/i)).toHaveCount(0);
  await expect(renglonDelDia(page)).toHaveCount(0);
  await expect(page.getByTestId("total-turno")).toHaveCount(0);
});

/**
 * El mismo defecto (input sin color de texto) vivía también en el wizard de
 * evento (`/shifts/new-event`, un solo paso, sin el flujo de 3 pantallas de
 * `/shifts/new`). Se corrige y se confirma acá con el mismo método: contraste
 * computado, no clases.
 */
test("evento: la fecha también se lee en oscuro y confirma el día", async ({ page }) => {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
      : route.continue()
  );
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(EMPLOYER),
    })
  );
  // Reloj fijo: el formulario rechaza un inicio que ya pasó (G14), y los días en
  // palabras de abajo son de una fecha concreta.
  await page.clock.setFixedTime(new Date("2026-09-01T12:00:00-03:00"));
  await page.goto("/shifts/new-event");
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));

  await sumarPuesto(page, /^Mozo/, "30000");
  await ponerHorario(page, "2026-09-19T21:00", "2026-09-20T04:00");

  // El día elegido, las horas y el renglón del puesto: contra el primer fondo
  // pintado.
  const dia = page.locator("#evento-horario-dia");
  const horas = page.locator("#evento-horario-entra");
  const puesto = page.locator('li[id^="rol-"]');
  for (const texto of [
    dia.getByText("sábado 19 de septiembre", { exact: true }),
    horas.getByText("21:00 a 04:00", { exact: true }),
    horas.getByText(/termina el domingo 20/),
    puesto.getByText(/Mozo\/a/),
    puesto.getByText("$30.000"),
  ]) {
    const medida = await texto.evaluate((el) => {
      let fondo = "rgba(0, 0, 0, 0)";
      for (let n: Element | null = el; n && fondo === "rgba(0, 0, 0, 0)"; n = n.parentElement) {
        fondo = getComputedStyle(n).backgroundColor;
      }
      return { color: getComputedStyle(el).color, fondo };
    });
    expect(
      contraste(medida.color, medida.fondo),
      `dark (evento): texto ${medida.color} sobre ${medida.fondo}`
    ).toBeGreaterThan(4.5);
  }

  await expect(page.getByText(/sábado.*19 de septiembre/i).first()).toBeVisible();
  await expect(page.getByText(/termina el domingo 20/i).first()).toBeVisible();
});
