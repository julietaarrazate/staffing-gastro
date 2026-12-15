import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, setTheme, skipSplash } from "./mocks";
import { PAGINAS_FIJAS, PUESTOS_PUBLICOS, TODAS_LAS_PAGINAS } from "../lib/paginas-publicas";

/**
 * Las páginas públicas (`components/publicas/PaginaPublica.tsx`): cada una
 * sale del servidor con su título, descripción y canónica propios, el h1, el
 * botón al alta con el rol correcto, las preguntas frecuentes también en datos
 * estructurados, y sin scroll horizontal en el celular.
 */

async function sinSesion(page: Page) {
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" })
  );
}

for (const pagina of TODAS_LAS_PAGINAS) {
  test(`${pagina.ruta}: título, canónica, h1 y botón de alta`, async ({ page }) => {
    await sinSesion(page);
    await page.goto(pagina.ruta);
    await expect(page).toHaveTitle(pagina.titulo);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", pagina.descripcion);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://www.oido.com.ar${pagina.ruta}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(pagina.h1);
    const alta = page.locator('[data-cta="publica-alta"]');
    await expect(alta.getByRole("link", { name: pagina.principal.label })).toHaveAttribute("href", pagina.principal.href);
  });
}

test("las preguntas frecuentes se ven y van en datos estructurados, con las migas", async ({ page }) => {
  await sinSesion(page);
  const puesto = PUESTOS_PUBLICOS.find((p) => p.slug === "bartender")!;
  await page.goto(puesto.pagina.ruta);
  const datos = await page.evaluate(() =>
    [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => {
      const d = JSON.parse(s.textContent ?? "null");
      return Array.isArray(d) ? d : [d];
    })
  );
  const faq = datos.find((d) => d["@type"] === "FAQPage");
  expect(faq.mainEntity.map((q: { name: string }) => q.name)).toEqual(puesto.pagina.preguntas.map((q) => q.pregunta));
  const migas = datos.find((d) => d["@type"] === "BreadcrumbList");
  expect(migas.itemListElement.map((i: { name: string }) => i.name)).toEqual(["Oído", "Puestos", "Bartender"]);

  const primera = page.locator("details.publica-pregunta").first();
  await primera.locator("summary").click();
  await expect(primera).toContainText(puesto.pagina.preguntas[0].respuesta);
});

test("la lista de puestos lleva a la página de cada uno", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/puestos");
  for (const p of PUESTOS_PUBLICOS) {
    await expect(page.getByRole("link", { name: p.etiqueta, exact: true })).toHaveAttribute("href", p.pagina.ruta);
  }
  await page.getByRole("link", { name: "Barista", exact: true }).click();
  await expect(page).toHaveURL(/\/puestos\/barista$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Barista para tu local");
});

test("un puesto que no existe da la página de no encontrada", async ({ page }) => {
  await sinSesion(page);
  const r = await page.goto("/puestos/astronauta");
  expect(r?.status()).toBe(404);
});

test("cada página enlaza a las demás páginas públicas", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/precios");
  const mas = page.getByRole("navigation", { name: "Más sobre Oído" });
  for (const p of PAGINAS_FIJAS.filter((x) => x.ruta !== "/precios")) {
    await expect(mas.getByRole("link", { name: p.nombre, exact: true })).toHaveAttribute("href", p.ruta);
  }
});

for (const tema of ["light", "dark"] as const) {
  test(`a 390 px no hay scroll horizontal (${tema})`, async ({ page }) => {
    await sinSesion(page);
    await setTheme(page, tema);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const ruta of ["/para-comercios", "/puestos", "/puestos/encargado-de-salon"]) {
      await page.goto(ruta);
      const ancho = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(ancho, ruta).toBeLessThanOrEqual(390);
    }
  });
}

test("la portada enlaza a las seis páginas públicas: tres desde el menú y tres desde su sección", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  // Los seis links están en el HTML sin abrir nada: es lo que lee un buscador.
  for (const p of PAGINAS_FIJAS) await expect(page.locator(`[data-landing] a[href="${p.ruta}"]`)).toHaveCount(1);
  // Las que se llaman igual que una sección se enlazan desde ella.
  await expect(page.locator("#como").getByRole("link", { name: "Cómo funciona, paso a paso" })).toHaveAttribute("href", "/como-funciona");
  await expect(page.locator("#trabajar a[data-pase-leer-mas]")).toHaveAttribute("href", "/para-trabajar");
  await expect(page.locator("#precios").getByRole("link", { name: "Ver más sobre precios" })).toHaveAttribute("href", "/precios");
  // Las otras tres, en el menú.
  await page.getByRole("button", { name: "Abrir menú" }).click();
  const fila = page.getByRole("navigation", { name: "Sobre Oído" });
  for (const nombre of ["Para locales", "Puestos", "Buenos Aires"]) await expect(fila.getByRole("link", { name: nombre, exact: true })).toBeVisible();
});
