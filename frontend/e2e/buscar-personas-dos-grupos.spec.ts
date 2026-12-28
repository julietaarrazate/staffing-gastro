import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * «Buscar personas» en dos grupos (ADR-0059, 2026-12-28, pedido de Abril).
 *
 * De una persona sólo se sabe dónde está si prendió «Disponible ahora». Antes
 * la pantalla decía «5 personas cerca de tu local» y le ponía metros y un pin a
 * todas, también a quien eligió la zona al registrarse y no está ahí. Ahora:
 * dos grupos con su explicación, metros sólo de quien está ahora, «Zona: …»
 * para el resto, y en el mapa un pin por persona que está y un círculo con el
 * número por zona.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const EMPLOYER = { id: "u-e", email: "e@oido.test", full_name: "Julieta Demo", role: "employer", status: "activo", is_active: true, is_verified: true };

/** Como la manda el servidor: de la zona, sin distancia ni punto, y con su zona. */
const deLaZona = (id: string, nombre: string, zone: string | null, extra: Record<string, unknown> = {}) => ({
  profile_id: id, user_id: `u-${id}`, full_name: nombre, photo_url: null, rating: 4.6, distance_km: null,
  latitude: null, longitude: null, skills: ["mozo"], is_live: false, position_updated_at: null, zone, ...extra,
});
const ahora = (id: string, nombre: string, extra: Record<string, unknown> = {}) =>
  deLaZona(id, nombre, "Caballito, CABA", {
    is_live: true, distance_km: 0.6, latitude: -34.5872, longitude: -58.4335,
    position_updated_at: new Date(Date.now() - 5 * 60_000).toISOString(), ...extra,
  });

const GENTE = [
  ahora("w1", "Sofía Ramírez"),
  // La zona, como la guarda la app: con su provincia. Una cuenta de antes
  // puede traerla a secas: es la misma zona.
  deLaZona("w2", "Lucas Medina", "Palermo, CABA"),
  deLaZona("w3", "Camila Ortiz", "Palermo", { rating: 0 }),
  deLaZona("w4", "Martín Paz", "Chacarita, CABA"),
];

async function buscar(page: Page, gente: unknown[], { theme = "light", ancho = 1280 }: { theme?: "light" | "dark"; ancho?: number } = {}) {
  await setTheme(page, theme);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  // Catch-all primero: Playwright resuelve la última ruta registrada.
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/companies/me/profile", (r) =>
    r.fulfill(json({ id: "c1", user_id: "u-e", name: "Bar Central", logo_url: null, category: null, description: null, address: "Honduras 5200", city: "Palermo, CABA", latitude: -34.5889, longitude: -58.4306 })),
  );
  await page.route("**/api/v1/matching/search**", (r) => r.fulfill(json(gente)));
  await page.setViewportSize({ width: ancho, height: ancho < 768 ? 800 : 900 });
  await page.goto("/search");
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

/** La lista: el panel en la compu, la hoja en el celular. */
const lista = (page: Page, ancho: number) => (ancho < 768 ? page.locator(".mapa-hoja") : page.locator("aside"));
const titulo = (page: Page, ancho: number) => (ancho < 768 ? page.locator(".mapa-cielo") : page.locator("aside")).getByRole("heading", { level: 1 });

for (const ancho of [390, 1280]) {
  test(`${ancho}px: el título y la lista separan a quien está ahora de la gente de la zona`, async ({ page }) => {
    await buscar(page, GENTE, { ancho });
    await expect(titulo(page, ancho)).toHaveText("1 disponible ahora, 3 de la zona");
    // Ya no promete que todas están cerca.
    await expect(page.getByText(/personas? cerca de tu local/)).toHaveCount(0);

    const panel = lista(page, ancho);
    const grupoAhora = panel.getByTestId("buscar-grupo-ahora");
    const grupoZona = panel.getByTestId("buscar-grupo-zona");
    await expect(grupoAhora.getByRole("heading", { level: 2 })).toHaveText("Disponibles ahora1");
    await expect(grupoAhora).toContainText("Avisaron que pueden trabajar ya. La distancia es desde donde están en este momento.");
    await expect(grupoZona.getByRole("heading", { level: 2 })).toHaveText("De la zona3");
    await expect(grupoZona).toContainText("Eligieron esta zona al registrarse. No sabemos dónde están ahora.");

    // Quien está ahora: su distancia y la marca verde. No se le pone la zona.
    const sofia = grupoAhora.getByRole("link", { name: /Sofía Ramírez/ });
    await expect(sofia).toContainText("a 600 m");
    await expect(sofia).toContainText("Disponible ahora");
    await expect(sofia.getByTestId("persona-zona")).toHaveCount(0);

    // La gente de la zona: su zona, sin metros ni kilómetros.
    const filas = grupoZona.getByRole("link");
    await expect(filas).toHaveCount(3);
    await expect(filas.nth(0)).toContainText("Zona: Palermo, CABA");
    await expect(filas.nth(2)).toContainText("Zona: Chacarita, CABA");
    for (const i of [0, 1, 2]) {
      await expect(filas.nth(i)).not.toContainText(/\d\s?(m|km)\b/);
      await expect(filas.nth(i)).not.toContainText("Disponible ahora");
    }
    // El primer grupo va primero.
    const orden = await panel.locator("section h2").allTextContents();
    expect(orden.map((t) => t.replace(/\d+$/, ""))).toEqual(["Disponibles ahora", "De la zona"]);
  });
}

test("el mapa: un pin con foto por persona que está ahora y un círculo con el número por zona", async ({ page }) => {
  await buscar(page, GENTE);
  // Un solo pin de persona: la que está disponible ahora, con su punto verde.
  const pines = page.locator(".pin-trabajador");
  await expect(pines).toHaveCount(1);
  await expect(page.getByLabel("Ver perfil de Sofía Ramírez")).toBeVisible();
  await expect(pines.locator(".pin-vivo")).toHaveCount(1);
  // De la gente de la zona no hay pin: no se sabe dónde está.
  await expect(page.getByLabel("Ver perfil de Lucas Medina")).toHaveCount(0);

  // «Palermo, CABA» y «Palermo» van en un solo círculo, con el nombre del barrio.
  const zonas = page.getByTestId("zona-en-el-mapa");
  await expect(zonas).toHaveCount(2);
  await expect(page.locator(".zona-nombre")).toHaveText(["Palermo", "Chacarita"]);
  await expect(page.getByRole("button", { name: "2 personas de la zona Palermo, tocá para acercar" })).toHaveText("2");
  await expect(page.getByRole("button", { name: "1 persona de la zona Chacarita, tocá para acercar" })).toHaveText("1");
  // El círculo se puede tocar con el dedo. Entra con un rebote (`markerPop`):
  // se mide cuando terminó, no a mitad de camino (daba 43,5 cada tanto).
  await zonas.first().evaluate((el) =>
    Promise.all((el.parentElement ?? el).getAnimations({ subtree: true }).map((a) => a.finished))
  );
  const caja = await zonas.first().boundingBox();
  expect(caja!.width).toBeGreaterThanOrEqual(44);
  expect(caja!.height).toBeGreaterThanOrEqual(44);
});

test("sólo gente de la zona: el título lo dice y no aparece el grupo vacío", async ({ page }) => {
  await buscar(page, GENTE.slice(1));
  const panel = page.locator("aside");
  await expect(panel.getByRole("heading", { level: 1 })).toHaveText("3 personas de la zona");
  await expect(panel.getByTestId("buscar-grupo-ahora")).toHaveCount(0);
  await expect(panel.getByTestId("buscar-grupo-zona")).toBeVisible();
  await expect(page.locator(".pin-trabajador")).toHaveCount(0);
});

test("sólo gente disponible ahora: el título lo dice y no aparece «De la zona»", async ({ page }) => {
  await buscar(page, [ahora("w1", "Sofía Ramírez"), ahora("w5", "Valentina Ríos", { distance_km: 2.4 })]);
  const panel = page.locator("aside");
  await expect(panel.getByRole("heading", { level: 1 })).toHaveText("2 disponibles ahora");
  await expect(panel.getByTestId("buscar-grupo-zona")).toHaveCount(0);
  await expect(page.getByTestId("zona-en-el-mapa")).toHaveCount(0);
  await expect(panel.getByRole("link", { name: /Valentina Ríos/ })).toContainText("a 2,4 km");
});

for (const ancho of [390, 1280]) {
  test(`${ancho}px: el mapa abre mostrando a todas: quien está ahora y cada círculo de zona, también el de más de 15 km`, async ({ page }) => {
    // Antes encuadraba el local y los tres más cercanos (la regla del mapa de
    // turnos): el título decía «5 de la zona» y había círculos fuera. Quilmes
    // está a unos 20 km de Palermo: la búsqueda admite radios de hasta 100 km.
    const gente = [
      ahora("w1", "Sofía Ramírez"),
      deLaZona("w2", "Lucas Medina", "Palermo, CABA"),
      deLaZona("w3", "Camila Ortiz", "Villa Crespo, CABA"),
      deLaZona("w4", "Martín Paz", "Chacarita, CABA"),
      deLaZona("w5", "Rocío Sosa", "Belgrano, CABA"),
      deLaZona("w6", "Tomás Vera", "Quilmes, Buenos Aires"),
    ];
    await buscar(page, gente, { ancho });
    const mapa = page.locator(".maplibregl-map").filter({ visible: true }).first();
    await expect(page.getByTestId("zona-en-el-mapa")).toHaveCount(5);
    const marcas = mapa.locator(".maplibregl-marker");
    // Lo que se ve del mapa: en el celular, entre el título con los filtros
    // (que flotan arriba) y la hoja (que asoma abajo).
    const caja = (await mapa.boundingBox())!;
    let arriba = caja.y;
    let abajo = caja.y + caja.height;
    if (ancho < 768) {
      const filtros = (await page.locator(".mapa-cielo .pointer-events-auto").first().boundingBox())!;
      arriba = filtros.y + filtros.height;
      abajo = (await page.locator(".mapa-hoja").boundingBox())!.y;
    }
    await expect(async () => {
      const n = await marcas.count();
      expect(n).toBeGreaterThanOrEqual(6); // la persona y los cinco círculos (y el local)
      for (let i = 0; i < n; i++) {
        const b = (await marcas.nth(i).boundingBox())!;
        const x = b.x + b.width / 2;
        const y = b.y + b.height / 2;
        expect(x).toBeGreaterThan(caja.x);
        expect(x).toBeLessThan(caja.x + caja.width);
        expect(y).toBeGreaterThan(arriba);
        expect(y).toBeLessThan(abajo);
      }
    }).toPass({ timeout: 8000 });
  });
}

test("quien no cargó zona va en «De la zona» sin inventarle una, y no va al mapa", async ({ page }) => {
  await buscar(page, [deLaZona("w6", "Persona Sin Zona", null), deLaZona("w7", "Zona Rara", "Barrio Inventado")]);
  const filas = page.locator("aside").getByTestId("buscar-grupo-zona").getByRole("link");
  await expect(filas).toHaveCount(2);
  await expect(filas.nth(0)).toContainText("Persona Sin Zona");
  await expect(filas.nth(0).getByTestId("persona-zona")).toHaveCount(0);
  await expect(filas.nth(0)).not.toContainText("Zona:");
  await expect(filas.nth(1)).toContainText("Zona: Barrio Inventado");
  // De ninguna se sabe dónde ponerla: siguen en la lista, sin círculo ni pin.
  await expect(page.getByTestId("zona-en-el-mapa")).toHaveCount(0);
  await expect(page.locator(".pin-trabajador")).toHaveCount(0);
});

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: los títulos de grupo, su explicación y el nombre de la zona en el mapa se leen`, async ({ page }) => {
    await buscar(page, GENTE, { theme });
    await expect(page.locator("aside").getByTestId("buscar-grupo-zona")).toBeVisible();
    await expect(page.getByTestId("zona-en-el-mapa")).toHaveCount(2);
    const medidas = await page.evaluate(() => {
      const lum = (c: string) => {
        const [r, g, b] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number).map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const fondo = (el: Element | null): string => {
        for (let n = el; n; n = n.parentElement) {
          const c = getComputedStyle(n).backgroundColor;
          if (!/rgba\(.*, 0\)$/.test(c) && c !== "transparent") return c;
        }
        return "rgb(255, 255, 255)";
      };
      const contraste = (el: Element) => {
        const [p, q] = [lum(getComputedStyle(el).color), lum(fondo(el))].sort((m, n) => n - m);
        return { texto: (el.textContent ?? "").trim().slice(0, 40), contraste: (p + 0.05) / (q + 0.05) };
      };
      return [
        ...document.querySelectorAll("aside section h2, aside section h2 span, aside section h2 + p, .zona-nombre, [data-testid=zona-en-el-mapa], [data-testid=persona-zona]"),
      ].map(contraste);
    });
    expect(medidas.length).toBeGreaterThanOrEqual(10);
    for (const m of medidas) expect(m.contraste, m.texto).toBeGreaterThanOrEqual(4.5);
  });
}
