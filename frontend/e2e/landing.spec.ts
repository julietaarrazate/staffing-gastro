import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, setTheme, skipSplash } from "./mocks";

/**
 * La landing (components/landing/pase/, «Pase» desde el 2026-12-13,
 * ADR-0037). Lo que se fija acá es lo que tiene que valer siempre: qué es y
 * para quién arriba de todo, que los botones lleven al alta correcta, que
 * los títulos no terminen en punto, que la comanda se imprima sola, que en
 * el plano se pueda elegir a quien viene, que los precios no muestren
 * montos, que las preguntas frecuentes vayan también en datos
 * estructurados, que no haya scroll horizontal a 390px, que con "reducir
 * movimiento" esté todo a la vista y que sin JavaScript se pueda leer.
 */

async function sinSesion(page: Page) {
  await skipSplash(page);
  await blockExternalHosts(page);
  // Catch-all primero: Playwright resuelve las rutas al revés (gana la última).
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" })
  );
}

/** Baja la página entera a pasos (como un dedo), para que cada bloque
 *  dispare su entrada. */
async function recorrer(page: Page) {
  const alto = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y <= alto; y += 400) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(20);
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
}

test("arriba de todo dice qué es y para quién, con los dos caminos al alta", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Encontrá tu");
  const hero = page.locator("#hero-ctas");
  await expect(hero.getByRole("link", { name: "Necesito personal" })).toHaveAttribute(
    "href",
    "/register?rol=comercio"
  );
  await expect(hero.getByRole("link", { name: "Quiero trabajar" })).toHaveAttribute(
    "href",
    "/register?rol=trabajador"
  );
  // Una sola línea bajo el título: qué es y dónde, sin tiempos (Julieta,
  // 2026-12-12; hasta entonces el inicio iba sin bajada).
  const inicio = page.locator("#inicio");
  await expect(inicio.getByText("Personal gastronómico por turno en Buenos Aires.")).toBeVisible();
  await expect(inicio.locator(".pase-bajada")).toHaveCount(1);
  // Bajo los botones, qué pasa al tocarlos mientras Oído abre barrio por
  // barrio: en positivo y sin un barrio primero (Julieta, 2026-12-13).
  await expect(inicio.locator(".pase-aviso")).toHaveText(
    "Abrimos barrio por barrio. Creá tu cuenta ahora y te avisamos el día del arranque."
  );
  const landing = page.locator("[data-landing]");
  await expect(landing.getByText(/Abrimos primero en Palermo|Todavía no/)).toHaveCount(0);
  await expect(landing.getByText(/Así se ve en la app/i)).toHaveCount(0);
  // Nada promete tiempos (decisión del 2026-11-18).
  await expect(landing.getByText(/\bminutos?\b|\bmin\b/i)).toHaveCount(0);
  await expect(page.getByText(/Conseguí un reemplazo en minutos/)).toHaveCount(0);
  await expect(page.getByText(/Publicar tu primer turno es gratis/)).toHaveCount(0);
  // El Navbar de la app no se muestra en "/" sin sesión: la landing trae el
  // suyo, con «Ingresar» a la vista arriba de todo.
  const header = page.locator("header");
  await expect(header).toHaveCount(1);
  await expect(header.getByRole("link", { name: "Ingresar" })).toHaveAttribute("href", "/login");
});

test("el menú del celular: las secciones, crear cuenta e iniciar sesión; Esc lo cierra", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const abrir = page.getByRole("button", { name: "Abrir menú" });
  await expect(abrir).toHaveAttribute("aria-expanded", "false");
  await abrir.click();
  const menu = page.getByRole("dialog", { name: "Menú" });
  await expect(menu.getByRole("navigation", { name: "Secciones" }).getByRole("link")).toHaveText(["Cómo funciona", "Para trabajar", "Precios", "Preguntas"]);
  // Debajo, más chicas, las páginas públicas que no se llaman igual que una sección.
  await expect(menu.getByRole("navigation", { name: "Sobre Oído" }).getByRole("link")).toHaveText(["Para locales", "Puestos", "Buenos Aires"]);
  await expect(menu.getByRole("link", { name: "Crear cuenta" })).toBeVisible();
  // «Crear cuenta» abre el alta sin rol, que pregunta primero quién sos.
  await expect(menu.getByRole("link", { name: "Crear cuenta" })).toHaveAttribute("href", "/register");
  await expect(menu.getByRole("link", { name: "Ingresar" })).toHaveAttribute("href", "/login");
  // Con el menú abierto, lo de atrás no se toca ni recibe el foco.
  await expect(page.locator("#contenido")).toHaveAttribute("inert", "");
  await page.keyboard.press("Escape");
  await expect(page.locator("#contenido")).not.toHaveAttribute("inert", "");
  await expect(abrir).toBeFocused();
  // Una sección del menú baja hasta ella y deja su nombre en la dirección.
  await abrir.click();
  await menu.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Precios" }).click();
  await expect(page).toHaveURL(/#precios$/);
  await expect(page.getByRole("heading", { level: 2, name: "Precios" })).toBeInViewport();
  // Pasado el inicio, «Crear cuenta» queda a mano en el encabezado.
  await expect(page.locator("header").getByRole("link", { name: "Crear cuenta" })).toHaveAttribute("href", "/register");
});

test("ningún título termina en punto", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const titulos = await page
    .locator("[data-landing] :is(h1, h2, h3)")
    .evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()));
  expect(titulos.length).toBeGreaterThan(6);
  expect(titulos.filter((t) => t.endsWith("."))).toEqual([]);
  // Las tarjetas de ejemplo no suman títulos ni links a perfiles inventados.
  await expect(page.locator('[data-landing] a[href^="/workers/"], [data-landing] a[href^="/companies/"]')).toHaveCount(0);
});

test("el encabezado: «Ingresar» y «Crear cuenta», sin repetir los botones del inicio; sobre el tomate, «Crear cuenta» en blanco", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const header = page.locator("header");
  // En la compu «Ingresar» y «Crear cuenta» están siempre a la vista;
  // «Necesito personal» y «Quiero trabajar» quedan en el inicio, una sola vez.
  await expect(header.getByRole("link", { name: "Ingresar" })).toHaveAttribute("href", "/login");
  const crear = header.getByRole("link", { name: "Crear cuenta" });
  await expect(crear).toHaveAttribute("href", "/register");
  await expect(crear).toHaveCSS("background-color", "rgb(184, 50, 28)");
  await expect(header.getByRole("link", { name: /Necesito personal|Quiero trabajar/ })).toHaveCount(0);
  // Las secciones van en el menú, igual que en el celular.
  await header.getByRole("button", { name: "Abrir menú" }).click();
  await page.getByRole("dialog", { name: "Menú" }).getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Para trabajar" }).click();
  await expect(page).toHaveURL(/#trabajar$/);
  await expect(page.getByRole("heading", { level: 2, name: /Turnos cerca tuyo/ })).toBeInViewport();
  // El foco del teclado va a la sección, no se queda en el encabezado.
  await expect(page.locator("#trabajar")).toBeFocused();
  // Sobre la franja tomate «Crear cuenta» pasa a blanco para no perderse.
  await expect(crear).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.locator("#trabajar").getByRole("link", { name: "Quiero trabajar" })).toHaveAttribute(
    "href",
    "/register?rol=trabajador"
  );
});

test("en la compu el menú entra por el costado: las secciones adentro, la página atrás y el velo lo cierra", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const header = page.locator("header");
  // Arriba quedan el «oído», los dos enlaces y el botón del menú; las secciones no.
  await expect(header.getByRole("link", { name: "Cómo funciona" })).toHaveCount(0);
  const abrir = header.getByRole("button", { name: "Abrir menú" });
  await abrir.click();
  const menu = page.getByRole("dialog", { name: "Menú" });
  await expect(menu.getByRole("navigation", { name: "Secciones" }).getByRole("link")).toHaveText(["Cómo funciona", "Para trabajar", "Precios", "Preguntas"]);
  // Debajo, más chicas, las páginas públicas que no se llaman igual que una sección.
  await expect(menu.getByRole("navigation", { name: "Sobre Oído" }).getByRole("link")).toHaveText(["Para locales", "Puestos", "Buenos Aires"]);
  await expect(menu.getByRole("link", { name: "Crear cuenta" })).toBeVisible();
  // Es un panel pegado al borde derecho, no la pantalla entera.
  const panel = menu.locator("> div");
  await expect.poll(async () => Math.round((await panel.boundingBox())!.x + (await panel.boundingBox())!.width)).toBe(1280);
  expect((await panel.boundingBox())!.width).toBeLessThan(480);
  // Con el menú abierto los enlaces de arriba se guardan: están adentro del panel.
  await expect(header.getByRole("link", { name: "Ingresar" })).toBeHidden();
  await expect(page.locator("#contenido")).toHaveAttribute("inert", "");
  // Tocar el velo, fuera del panel, lo cierra.
  await page.mouse.click(300, 500);
  await expect(abrir).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#contenido")).not.toHaveAttribute("inert", "");
  await expect(header.getByRole("link", { name: "Ingresar" })).toBeVisible();
});

test("la comanda del inicio se escribe sola, se imprime y recibe el sello", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const figura = page.locator("#inicio figure");
  await expect(figura.locator("figcaption")).toHaveText("Pedilo como lo dirías");
  // Es un ejemplo que se mira, no un campo: se lee entero aunque se esté escribiendo.
  await expect(figura.getByRole("img", { name: "Ejemplo de pedido: Necesito un mozo hoy de 21 a 2, pago 70.000" })).toBeVisible();
  await expect(page.locator("[data-landing]").getByRole("textbox")).toHaveCount(0);
  // Sin hora (antes «Comanda · Tu bar · 20:46»).
  await expect(figura.locator(".pase-comanda-tope")).toHaveText("Comanda · Tu bar");
  await expect(figura.locator(".pase-papel")).toContainText("Mozo");
  await expect(figura.locator(".pase-papel")).toContainText("Hoy, de 21 a 2 h");
  await expect(figura.locator(".pase-papel")).toContainText("$70.000");
  await expect(figura.locator(".pase-sello")).toHaveText("¡Oído!");
  await expect(figura.locator(".pase-sello")).toHaveCSS("opacity", "1", { timeout: 15_000 });
});

test("en el celular, «mozo» dura lo mismo que los demás puestos del título: no espera a la comanda", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const puesto = page.locator("h1 .pase-mezcla");
  await expect(puesto).toHaveAttribute("data-texto", "mozo");
  // Antes «mozo» quedaba quieto más que los demás y el título se leía como
  // fijo (Abril, 2026-12-13). En el celular la comanda va más abajo: no hay
  // nada que esperar.
  await expect(puesto).toHaveAttribute("data-texto", "bartender", { timeout: 6500 });
  const desde = Date.now();
  await expect(puesto).toHaveAttribute("data-texto", "bachero", { timeout: 6500 });
  expect(Date.now() - desde).toBeLessThan(4500);
});

test("en la compu, el título acompaña a la comanda de al lado: «mozo» cambia recién después del sello", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  // Qué pasa primero: ¿cae el sello o el título pasa al puesto siguiente?
  const primero = await page.evaluate(
    () =>
      new Promise<string>((resolver) => {
        const puesto = document.querySelector("h1 .pase-mezcla");
        const sello = document.querySelector("#inicio .pase-sello");
        const mirar = () => {
          if (!puesto || !sello) return resolver("falta una pieza");
          if (Number(getComputedStyle(sello).opacity) > 0) return resolver("sello");
          if (puesto.getAttribute("data-texto") === "bartender") return resolver("título");
          requestAnimationFrame(mirar);
        };
        mirar();
      })
  );
  expect(primero).toBe("sello");
  // Y después del sello sigue la vuelta.
  await expect(page.locator("h1 .pase-mezcla")).toHaveAttribute("data-texto", "bartender", { timeout: 6500 });
});

test("en el celular la comanda va aparte, con su título, y se imprime al llegar a ella", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  await expect(page.locator("#inicio figure")).toBeHidden();
  const titulo = page.getByRole("heading", { level: 2, name: "Pedilo como lo dirías" });
  await titulo.scrollIntoViewIfNeeded();
  const aparte = page.locator('section[aria-labelledby="pedilo-titulo"]');
  await aparte.locator(".pase-comandera").scrollIntoViewIfNeeded();
  await expect(aparte.locator(".pase-sello")).toHaveCSS("opacity", "1", { timeout: 15_000 });
});

test("el plano: se postulan cuatro, elegís a quien quieras y viene para tu bar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/#como");
  const como = page.locator("#como");
  await expect(como.getByRole("heading", { level: 2 })).toHaveText("Alguien libre,a pocas cuadras");
  const postulados = como.locator(".pase-postulados");
  // Las personas son de ejemplo y la lista lo dice.
  await expect(postulados).toContainText("Ejemplo");
  await expect(postulados.getByRole("button")).toHaveCount(4);
  await postulados.getByRole("button", { name: "Elegir a Diego R." }).click();
  await expect(como.getByRole("status")).toHaveText("Diego dijo «¡Oído!» y viene para tu bar.");
  const elegido = postulados.getByRole("button", { name: "Elegiste a Diego R." });
  await expect(elegido).toHaveAttribute("aria-pressed", "true");
  await expect(elegido).toHaveText("Elegido");
  await expect(postulados).toContainText(/En camino · a \d cuadras?/);
  await expect(como.getByRole("img", { name: "Plano del barrio: Diego confirmó y viene caminando a tu bar" })).toBeVisible();
  // El camino al alta está siempre a la vista, con el mismo botón del inicio.
  await expect(como.getByRole("link", { name: "Necesito personal" })).toHaveAttribute("href", "/register?rol=comercio");
  // Sin reloj ni minutos: en la landing se leen como una promesa.
  await expect(como).not.toContainText(/\d min|\d{2}:\d{2}/);
  // Otra persona: «Elegida», en femenino.
  await postulados.getByRole("button", { name: "Elegir a Camila P." }).click();
  await expect(postulados.getByRole("button", { name: "Elegiste a Camila P." })).toHaveText("Elegida");
  await expect(postulados.getByRole("button", { name: "Elegir a Diego R." })).toHaveText("Elegir");
  // Tocar de nuevo a quien está elegida la suelta.
  await postulados.getByRole("button", { name: "Elegiste a Camila P." }).click();
  await expect(como.getByRole("status")).toHaveText("Se postularon 4. Elegí a quien quieras.");
  // En el plano, tu local es cuadrado y las personas, redondas: el mismo par de íconos de los dos lados.
  await expect(como.locator('.pase-plano [data-marca="local"]')).toHaveCount(1);
  await expect(como.locator('.pase-plano [data-marca="persona"]')).toHaveCount(4);
});

test("los dos lados: la pastilla cambia entre «Necesito personal» y «Quiero trabajar», con otro fondo y otro plano", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const lados = page.locator("[data-pase-lados]");
  const pastilla = lados.locator("[data-pase-pastilla]");
  const local = pastilla.getByRole("button", { name: "Necesito personal" });
  const trabajo = pastilla.getByRole("button", { name: "Quiero trabajar" });
  await pastilla.scrollIntoViewIfNeeded();
  // Arranca del lado del local, sobre el papel.
  await expect(local).toHaveAttribute("aria-pressed", "true");
  await expect(trabajo).toHaveAttribute("aria-pressed", "false");
  await expect(lados).toHaveCSS("background-color", "rgb(232, 229, 233)");
  await expect(page.locator("#como")).toBeVisible();
  await expect(page.locator("#trabajar")).toBeHidden();
  // Del otro lado: el tomate, el plano con los tres locales y vos, y los turnos.
  await trabajo.click();
  await expect(trabajo).toHaveAttribute("aria-pressed", "true");
  await expect(local).toHaveAttribute("aria-pressed", "false");
  await expect(lados).toHaveCSS("background-color", "rgb(214, 59, 34)");
  const trabajar = page.locator("#trabajar");
  await expect(trabajar).toBeVisible();
  await expect(page.locator("#como")).toBeHidden();
  await expect(trabajar.getByRole("heading", { level: 2 })).toHaveText("Turnos cerca tuyo,cuando quieras");
  await expect(trabajar.locator('.pase-plano [data-marca="local"]')).toHaveCount(3);
  await expect(trabajar.getByRole("link", { name: "Quiero trabajar" })).toHaveAttribute("href", "/register?rol=trabajador");
  // Te postulás, el local te elige y vas caminando.
  await trabajar.getByRole("button", { name: "Postularme al turno de Mozo/a en El Remanso" }).click();
  await expect(trabajar.getByRole("status")).toHaveText("El Remanso te eligió: dijiste «¡Oído!» y vas para allá.");
  await expect(trabajar.getByRole("button", { name: "Te eligieron en El Remanso" })).toHaveText("Te eligieron");
  await expect(trabajar.getByRole("img", { name: "Plano del barrio: te eligieron en El Remanso y vas caminando" })).toBeVisible();
  await expect(trabajar).not.toContainText(/\d min|\d{2}:\d{2}/);
  // Y de vuelta.
  await local.click();
  await expect(page.locator("#como")).toBeVisible();
  await expect(trabajar).toBeHidden();
});

test("los dos lados: el bloque mide lo que mide el lado que se ve, sin hueco antes de «Precios»", async ({ page }) => {
  await sinSesion(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const hueco = (lado: string) =>
    page.evaluate((id) => {
      const s = document.querySelector<HTMLElement>(id)!;
      const precios = document.querySelector<HTMLElement>("#precios")!;
      return Math.round(precios.getBoundingClientRect().top - s.getBoundingClientRect().bottom);
    }, lado);
  await expect.poll(() => hueco("#como")).toBeLessThanOrEqual(1);
  await page.locator("[data-pase-pastilla]").getByRole("button", { name: "Quiero trabajar" }).click();
  await expect.poll(() => hueco("#trabajar")).toBeLessThanOrEqual(1);
  // La cinta de puestos pasa arriba de los dos lados, de adorno.
  await expect(page.locator("#trabajar .pase-cinta")).toHaveCount(1);
  await expect(page.locator("#como .pase-cinta")).toHaveCount(1);
});

test("/#trabajar abre el lado de quien trabaja", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/#trabajar");
  await expect(page.locator("#trabajar")).toBeVisible();
  await expect(page.locator("#como")).toBeHidden();
  await expect(page.locator("[data-pase-pastilla]").getByRole("button", { name: "Quiero trabajar" })).toHaveAttribute("aria-pressed", "true");
});

test("las preguntas frecuentes también van como datos estructurados", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const datos = await page
    .locator('script[type="application/ld+json"]')
    .evaluateAll((els) => els.map((el) => JSON.parse(el.textContent ?? "null")).flat());
  const faq = datos.find((d) => d?.["@type"] === "FAQPage");
  const visibles = await page.locator("#preguntas summary").allTextContents();
  expect(faq.mainEntity.map((q: { name: string }) => q.name)).toEqual(visibles.map((t) => t.trim()));
  const marca = datos.find((d) => d?.["@type"] === "Organization");
  // Las cuentas oficiales van declaradas para los buscadores; son las
  // mismas del pie (`lib/redes.ts`).
  expect(marca.sameAs).toEqual([
    "https://www.instagram.com/oidoapp/",
    "https://www.tiktok.com/@oidoapp",
    "https://x.com/oidoapp",
    "https://www.linkedin.com/company/oidoapp/",
  ]);
  // Se abre sin JavaScript (details/summary).
  await page.getByText("¿Qué pasa si no viene?").click();
  await expect(page.getByText(/elegís a otra persona de las que se postularon/)).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /oido\.com\.ar\/?$/);
  // Debajo, cómo escribirle a Oído: WhatsApp o mail (Julieta, 2026-12-13);
  // las redes están en el pie.
  const contacto = page.locator("#preguntas .pase-contacto");
  await expect(contacto.getByRole("link", { name: "Escribinos por WhatsApp" })).toHaveAttribute("href", "https://wa.me/5491172995804");
  await expect(contacto.getByRole("link", { name: "hola@oido.com.ar" })).toHaveAttribute("href", "mailto:hola@oido.com.ar");
});

test("se recorre entera sin errores ni scroll horizontal a 390px", async ({ page }) => {
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(String(e)));
  await sinSesion(page);
  await page.goto("/");
  await page.waitForTimeout(600);
  await recorrer(page);
  await expect(page.locator("[data-landing] footer")).toBeVisible();
  const { ancho, scroll } = await page.evaluate(() => ({
    ancho: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(ancho);
  expect(errores).toEqual([]);
});

test("los precios no muestran montos: dos tarjetas, una por público, cada una con su camino al alta", async ({ page }) => {
  // Decisión de Julieta, 2026-12-12: los planes para comercios se anuncian
  // más adelante. Queda lo definido: sin comisión por turno y gratis para
  // quien trabaja. Los planes no se piden a la API desde la landing.
  await sinSesion(page);
  const pedidos: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/subscription/plans")) pedidos.push(r.url());
  });
  await page.goto("/#precios");
  const precios = page.locator("#precios");
  await expect(precios.getByRole("heading", { level: 2 })).toHaveText("Precios");
  // Dos tarjetas con la misma forma: rótulo, palabra y botón, sin bajadas
  // (Julieta, 2026-12-13). La comisión, que es cero, va en el rótulo del local.
  const tarjetas = precios.locator("article");
  await expect(tarjetas).toHaveCount(2);
  const local = precios.locator('[data-precio="local"]');
  await expect(local.getByRole("heading", { level: 3 })).toHaveText("Planes para el local, sin comisión por turno");
  await expect(local.locator("p")).toHaveText(["Pronto"]);
  await expect(local.getByRole("link")).toHaveAccessibleName("Necesito personal");
  await expect(local.getByRole("link")).toHaveAttribute("href", "/register?rol=comercio");
  const trabajo = precios.locator('[data-precio="trabajo"]');
  await expect(trabajo.getByRole("heading", { level: 3 })).toHaveText("Para quien trabaja");
  await expect(trabajo.locator("p")).toHaveText(["Gratis"]);
  await expect(trabajo.getByRole("link")).toHaveAccessibleName("Quiero trabajar");
  await expect(trabajo.getByRole("link")).toHaveAttribute("href", "/register?rol=trabajador");
  // Ningún monto de plan, ni planes para elegir.
  await expect(precios).not.toContainText(/\$\s?\d/);
  await expect(precios).not.toContainText("por mes");
  await expect(precios.getByRole("button")).toHaveCount(0);
  // Dos caminos al alta, uno por tarjeta, y debajo el link a la página de precios.
  await expect(precios.locator("article").getByRole("link")).toHaveCount(2);
  await expect(precios.getByRole("link", { name: "Ver más sobre precios" })).toHaveAttribute("href", "/precios");
  expect(pedidos).toEqual([]);
});

test("el resultado de Google: título y descripción propios, y los precios fuera del recorte", async ({ page }) => {
  // Pedido de Julieta, 2026-12-11: Google mostraba «oído — Personal
  // gastronómico, ya.» y armaba la descripción con la carta («Inicial$9.900
  // por mes…»), con las palabras pegadas.
  await sinSesion(page);
  await page.goto("/");
  await expect(page).toHaveTitle("Oído: pedí un mozo, bartender o cocinero online");
  const descripcion = page.locator('meta[name="description"]');
  await expect(descripcion).toHaveAttribute("content", /^Oído es una plataforma argentina que conecta locales gastronómicos con mozos, bartenders, cocineros, bacheros y baristas\./);
  // La tarjeta para compartir dice lo mismo y no pierde la imagen.
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Oído: pedí un mozo, bartender o cocinero online");
  await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute("content", /\/og\/oido\.jpg/);
  // Google no usa la sección de precios para el recorte, pero la sigue viendo.
  await expect(page.locator("#precios")).toHaveAttribute("data-nosnippet", "");
});

/** Las cajas de cada tarjeta de precios: el rótulo, la palabra y el botón. */
function medirTarjetas(tarjetas: Element[]) {
  const caja = (r: DOMRect) => ({
    izq: Math.round(r.left),
    der: Math.round(r.right),
    arriba: Math.round(r.top),
    abajo: Math.round(r.bottom),
  });
  return tarjetas.map((tarjeta) => {
    const palabra = document.createRange();
    palabra.selectNodeContents(tarjeta.querySelector("p")!);
    return {
      tarjeta: caja(tarjeta.getBoundingClientRect()),
      rotulo: caja(tarjeta.querySelector("h3")!.getBoundingClientRect()),
      palabra: caja(palabra.getBoundingClientRect()),
      boton: caja(tarjeta.querySelector("a")!.getBoundingClientRect()),
    };
  });
}

// En ningún ancho la palabra grande o el botón se salen de su tarjeta, ni se
// pisan entre sí (crítica de la landing, 2026-12-12: en la carta anterior el
// nombre pisaba lo que costaba).
for (const ancho of [320, 360, 390, 430, 600, 768, 1024, 1440]) {
  test(`a ${ancho} px las tarjetas de precios no se pisan ni se salen`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await sinSesion(page);
    await page.goto("/#precios");
    const cajas = await page.locator("#precios article").evaluateAll(medirTarjetas);
    expect(cajas.length).toBe(2);
    for (const { tarjeta, rotulo, palabra, boton } of cajas) {
      for (const pieza of [rotulo, palabra, boton]) {
        expect(pieza.izq).toBeGreaterThanOrEqual(tarjeta.izq);
        expect(pieza.der).toBeLessThanOrEqual(tarjeta.der);
      }
      expect(palabra.arriba).toBeGreaterThanOrEqual(rotulo.abajo - 6);
      expect(boton.arriba).toBeGreaterThanOrEqual(palabra.abajo - 6);
      expect(boton.abajo).toBeLessThanOrEqual(tarjeta.abajo);
    }
  });
}

for (const [ancho, alto] of [
  [390, 844],
  [1440, 900],
] as const) {
  test(`a ${ancho} px: botones de 44 px, ningún texto de menos de 12 px y «Para trabajar» con tres turnos de ejemplo`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    await sinSesion(page);
    await page.goto("/");
    await page.waitForTimeout(400);
    await recorrer(page);
    const medidas = await page.evaluate(() => {
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
      };
      const altos = [...document.querySelectorAll("header nav a, [data-landing] footer nav a, [data-landing] footer nav button")]
        .filter(visible)
        .map((el) => ({ texto: el.textContent!.trim(), alto: Math.round(el.getBoundingClientRect().height) }));
      const chicos: string[] = [];
      const nodos = document.createTreeWalker(document.querySelector("[data-landing]")!, NodeFilter.SHOW_TEXT);
      while (nodos.nextNode()) {
        const el = nodos.currentNode.parentElement!;
        if (!nodos.currentNode.textContent!.trim() || el.closest(".sr-only") || !visible(el)) continue;
        const px = parseFloat(getComputedStyle(el).fontSize);
        if (px < 12) chicos.push(`${px}px «${nodos.currentNode.textContent!.trim().slice(0, 30)}»`);
      }
      return { altos, chicos };
    });
    expect(medidas.altos.length).toBeGreaterThanOrEqual(5);
    for (const a of medidas.altos) expect(a.alto, a.texto).toBeGreaterThanOrEqual(44);
    expect(medidas.chicos).toEqual([]);
    // «Para trabajar»: tres turnos con el pago a la vista, en locales de
    // ejemplo (no «Tu bar»), y la lista dice que son un ejemplo.
    const trabajar = page.locator("#trabajar");
    await expect(trabajar.locator("[data-turno]")).toHaveCount(3);
    await expect(trabajar.locator("[data-pago]")).toHaveText(["$70.000", "$62.000", "$65.000"]);
    await expect(trabajar).toContainText("Bar La Vasca · Hoy, de 21 a 2 h");
    await expect(trabajar.locator(".pase-turnos li").first()).toContainText("Ejemplo");
    await expect(trabajar).toContainText("Te paga el local, directo y sin comisión.");
    await expect(trabajar).not.toContainText("Tu bar");
  });
}

test("las preguntas cuentan el arranque en positivo y por toda la Ciudad", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const preguntas = page.locator("#preguntas");
  await expect(preguntas.locator("summary").first()).toHaveText("¿Ya funciona?");
  await preguntas.getByText("¿Ya funciona?").click();
  await expect(preguntas.getByText("Ya podés crear tu cuenta y dejar tu perfil listo. Te avisamos el día del arranque.")).toBeVisible();
  await preguntas.getByText("¿En qué barrios va a estar?").click();
  await expect(preguntas.getByText(/En toda la Ciudad de Buenos Aires\. Abrimos barrio por barrio/)).toBeVisible();
  // Julieta, 2026-12-13: sin «todavía no» y sin un barrio primero.
  await expect(preguntas.getByText(/Todavía no|Abrimos primero en Palermo/)).toHaveCount(0);
});

test("el pie tiene «Compartir»: abre el menú del teléfono con el link, o WhatsApp si no hay", async ({ page }) => {
  // Con menú de compartir (celular): recibe el texto y el link por separado.
  await page.addInitScript(() => {
    const w = window as unknown as { __compartido?: unknown };
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: (datos: unknown) => {
        w.__compartido = datos;
        return Promise.resolve();
      },
    });
  });
  await sinSesion(page);
  await page.goto("/");
  const compartir = page.locator("[data-landing] footer").getByRole("button", { name: "Compartir Oído" });
  await expect(compartir).toHaveText("Compartir");
  await compartir.click();
  const datos = await page.evaluate(() => (window as unknown as { __compartido?: { url: string; text: string } }).__compartido);
  expect(datos?.url).toBe("https://www.oido.com.ar");
  expect(datos?.text).toContain("Oído");
  expect(datos?.text).not.toContain("http");
  // Sin menú de compartir (compu): abre WhatsApp con el texto y el link.
  await page.evaluate(() => {
    delete (navigator as unknown as { share?: unknown }).share;
    const w = window as unknown as { __abierto?: string };
    window.open = (url) => {
      w.__abierto = String(url);
      return null;
    };
  });
  // Que de verdad no quede el menú: si no, este tramo probaría el de arriba.
  expect(await page.evaluate(() => "share" in navigator)).toBe(false);
  await compartir.click();
  const abierto = await page.evaluate(() => (window as unknown as { __abierto?: string }).__abierto);
  expect(abierto).toMatch(/^https:\/\/wa\.me\/\?text=/);
  expect(decodeURIComponent(abierto ?? "")).toMatch(/ https:\/\/www\.oido\.com\.ar$/);
});

test("el pie tiene las cuatro redes de Oído, con nombre para el lector y 44 px para el dedo", async ({ page }) => {
  // Julieta, 2026-12-13: íconos chicos de un solo color debajo del ©. Son
  // las mismas direcciones que los datos estructurados (`lib/redes.ts`).
  await sinSesion(page);
  await page.goto("/");
  const redes = page.getByRole("list", { name: "Oído en redes" });
  await redes.scrollIntoViewIfNeeded();
  const links = redes.getByRole("link");
  await expect(links).toHaveCount(4);
  const esperadas = [
    ["Oído en Instagram", "https://www.instagram.com/oidoapp/"],
    ["Oído en TikTok", "https://www.tiktok.com/@oidoapp"],
    ["Oído en X", "https://x.com/oidoapp"],
    ["Oído en LinkedIn", "https://www.linkedin.com/company/oidoapp/"],
  ];
  for (const [i, [nombre, url]] of esperadas.entries()) {
    const link = links.nth(i);
    await expect(link).toHaveAccessibleName(nombre);
    await expect(link).toHaveAttribute("href", url);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener/);
    const caja = await link.boundingBox();
    expect(caja!.width).toBeGreaterThanOrEqual(44);
    expect(caja!.height).toBeGreaterThanOrEqual(44);
  }
});

test("con el tema oscuro elegido, la landing mantiene su paleta propia", async ({ page }) => {
  await setTheme(page, "dark");
  await sinSesion(page);
  await page.goto("/");
  // La app sí se oscurece (data-theme="dark" en <html>); la landing fija la
  // suya: negro en el inicio y secciones claras en el medio (ADR-0037).
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(10, 10, 10)");
  await expect(page.locator("#como")).toHaveCSS("background-color", "rgb(232, 229, 233)");
  await expect(page.locator("#preguntas")).toHaveCSS("background-color", "rgb(240, 237, 237)");
  // Las piezas que comparte con la app (los pasos para instalar) se leen
  // sobre la sección clara: su texto no pasa a claro con el tema.
  await page.locator("#instalar summary").click();
  const rotulo = await page.locator("#instalar dt").first().evaluate((el) => getComputedStyle(el).color);
  const [r, g, b] = rotulo.match(/\d+/g)!.map(Number);
  expect(Math.max(r, g, b)).toBeLessThan(110);
});

test("landing «Pase»: negra, con el título en tiza, el isotipo arriba y en el pie y la barra del celular en negro", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  await expect(page.locator("[data-landing]")).toHaveAttribute("data-palette", "pase");
  // Al entrar hay un solo logotipo: el grande del inicio. El de la barra aparece cuando ese ya no se ve.
  await expect(page.locator("[data-pase-logo]").first().getByRole("img", { name: "Oído" })).toBeVisible();
  await expect(page.locator("header").getByRole("img", { name: "Oído" })).toBeHidden();
  await page.locator("#precios").scrollIntoViewIfNeeded();
  await expect(page.locator("header").getByRole("img", { name: "Oído" })).toBeVisible();
  // Al final pasa lo mismo: con el logotipo blanco del pie a la vista, la barra guarda el suyo.
  await page.locator("[data-landing] footer [data-pase-logo]").scrollIntoViewIfNeeded();
  await expect(page.locator("header").getByRole("img", { name: "Oído" })).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator("header").getByRole("img", { name: "Oído" })).toBeHidden();
  await expect(page.locator("[data-landing] footer").getByRole("img", { name: "Oído" })).toHaveCount(1);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(10, 10, 10)");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#0a0a0a");
  const letra = await page.getByRole("heading", { level: 1 }).evaluate((el) => getComputedStyle(el).fontFamily);
  expect(letra).toMatch(/Covered.By.Your.Grace/i);
  // El título dice la lista de puestos una vez; la palabra que cambia es
  // sólo para la vista.
  await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName("Encontrá tu mozo, bartender, bachero, barista o cocinero");
  // La foto del fondo son dos cuadros de la misma escena, decorativos.
  await expect(page.locator('[data-landing] img[src^="/landing/pase/riel-"]')).toHaveCount(2);
  // La azul «tinta» no se descarga: ni su encabezado ni su rueda de fotos.
  await expect(page.locator(".landing-hero, .landing-isotipo-cab")).toHaveCount(0);
});

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36";

test.describe("instalar en iPhone", () => {
  test.use({ userAgent: IPHONE_UA, viewport: { width: 390, height: 844 }, hasTouch: true });

  test("un renglón por celular, primero iPhone: Safari, Compartir y Agregar a inicio", async ({ page }) => {
    await sinSesion(page);
    await page.goto("/");
    const instalar = page.locator("#instalar");
    await instalar.locator("summary").click();
    await expect(instalar.locator("dt")).toHaveText(["iPhone", "Android"]);
    await expect(instalar.locator("dd").first()).toContainText("En Safari, tocá Compartir y elegí Agregar a inicio.");
    await expect(instalar.locator("dd").nth(1)).toContainText("En Chrome, tocá y elegí Instalar app.");
    await expect(instalar).toContainText("¡Listo! Ya tenés Oído en tu celular.");
    // Corto: sin el párrafo de arriba (2026-12-13).
    await expect(instalar).not.toContainText("sin pasar por ninguna tienda");
  });
});

test.describe("instalar en Android", () => {
  test.use({ userAgent: ANDROID_UA, viewport: { width: 390, height: 844 }, hasTouch: true });

  test("con el aviso del navegador, el botón instala directo", async ({ page }) => {
    await sinSesion(page);
    // El navegador avisa que se puede instalar (lo simulamos antes de cargar).
    await page.addInitScript(() => {
      window.addEventListener("load", () => {
        const e = new Event("beforeinstallprompt") as Event & Record<string, unknown>;
        e.prompt = async () => {
          (window as unknown as { __prompted: boolean }).__prompted = true;
        };
        e.userChoice = Promise.resolve({ outcome: "accepted" });
        window.dispatchEvent(e);
      });
    });
    await page.goto("/");
    const instalar = page.locator("#instalar");
    await instalar.locator("summary").click();
    await instalar.getByRole("button", { name: "Instalar Oído" }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __prompted?: boolean }).__prompted)).toBe(true);
    // Instalada, la pregunta lo dice en vez de mostrar pasos.
    await expect(instalar).toContainText("Ya tenés Oído instalada");
  });
});

test("abierta desde el ícono instalado y sin sesión, muestra la landing con «Ingresar» y los dos caminos al alta", async ({ page }) => {
  await sinSesion(page);
  await page.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (q: string) =>
      q === "(display-mode: standalone)" ? ({ ...original(q), matches: true } as MediaQueryList) : original(q);
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Encontrá tu");
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("header").getByRole("link", { name: "Ingresar" })).toBeVisible();
  // Crear la cuenta: los dos botones del inicio.
  await expect(page.locator("#hero-ctas").getByRole("link")).toHaveText(["Necesito personal", "Quiero trabajar"]);
});

test.describe("con reducir movimiento", () => {
  test.use({ reducedMotion: "reduce" });

  test("todo está a la vista desde el principio, sin nada fijado al scroll", async ({ page }) => {
    await sinSesion(page);
    await page.goto("/");
    // Sin telón de apertura.
    await expect(page.locator(".pase-apertura")).toBeHidden();
    // La comanda ya impresa, con su sello, apenas se llega a ella.
    const aparte = page.locator('section[aria-labelledby="pedilo-titulo"]');
    await aparte.locator(".pase-comandera").scrollIntoViewIfNeeded();
    await expect(aparte.locator(".pase-sello")).toHaveCSS("opacity", "1");
    await expect(aparte.locator(".pase-comanda-tope")).toHaveText("Comanda · Tu bar");
    // El plano, con Lucía ya en camino y quieta.
    const como = page.locator("#como");
    await como.locator(".pase-plano").scrollIntoViewIfNeeded();
    await expect(como.getByRole("status")).toHaveText("Lucía dijo «¡Oído!» y viene para tu bar.");
    await expect(como.locator(".pase-postulados")).toContainText("En camino · a 3 cuadras");
    // Sin reloj ni minutos: en la landing se leen como una promesa.
    await expect(como).not.toContainText(/\d min|\d{2}:\d{2}/);
    // La palabra del título no cambia.
    await page.waitForTimeout(600);
    await expect(page.locator("#inicio h1")).toContainText("mozo");
    // Ningún bloque queda esperando su entrada.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator('[data-reveal="pending"]')).toHaveCount(0);
    // Ninguna sección queda fijada (el único `sticky` es el encabezado).
    const sticky = await page.evaluate(
      () =>
        Array.from(document.querySelectorAll("[data-landing] section *")).filter(
          (el) => getComputedStyle(el).position === "sticky"
        ).length
    );
    expect(sticky).toBe(0);
  });
});

test("la historia de un turno sigue en /historia, fuera de los buscadores", async ({ page }) => {
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(String(e)));
  await sinSesion(page);
  await page.goto("/historia");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Personal gastronómico,\s*ya\./);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await page.waitForTimeout(600);
  await recorrer(page);
  await expect(page.getByText("¡Oído!").first()).toBeAttached();
  expect(errores).toEqual([]);
});

test("a 320 px, los turnos de «Para trabajar» quedan dentro de su panel y el pago no pisa al puesto", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await sinSesion(page);
  await page.goto("/");
  const panel = page.locator("#trabajar");
  await panel.scrollIntoViewIfNeeded();
  const caja = (await panel.boundingBox())!;
  const turnos = page.locator("#trabajar [data-turno]");
  await expect(turnos).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    const t = (await turnos.nth(i).boundingBox())!;
    expect(t.x).toBeGreaterThanOrEqual(caja.x);
    expect(t.x + t.width).toBeLessThanOrEqual(caja.x + caja.width);
    const puesto = (await turnos.nth(i).locator("p span").first().boundingBox())!;
    const pago = (await turnos.nth(i).locator("[data-pago]").boundingBox())!;
    expect(pago.x).toBeGreaterThanOrEqual(puesto.x + puesto.width);
    expect(pago.x + pago.width).toBeLessThanOrEqual(t.x + t.width);
  }
});

test.describe("sin JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("el telón de la apertura se va solo y la página se lee entera", async ({ page }) => {
    await page.route("**/api/v1/**", (route) => route.fulfill({ status: 404, contentType: "application/json", body: "{}" }));
    await page.goto("/");
    await expect(page.locator(".pase-apertura")).toBeHidden({ timeout: 8_000 });
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Encontrá tu");
    await expect(page.locator("#hero-ctas").getByRole("link")).toHaveCount(2);
    // Los dos lados van uno debajo del otro, los dos a la vista y sin interruptor.
    await expect(page.locator("#como")).toBeVisible();
    await expect(page.locator("#trabajar")).toBeVisible();
    await expect(page.locator("[data-pase-pastilla]")).toBeHidden();
    // Las preguntas se abren igual (details/summary) y nada espera su entrada.
    await expect(page.locator("#preguntas summary")).toHaveCount(7);
    await page.getByText("¿Cómo le pago a quien trabaja?").click();
    await expect(page.getByText("Le pagás vos directo, como acuerden, sin comisión y sin intermediarios.")).toBeVisible();
    await expect(page.locator('[data-reveal="pending"]')).toHaveCount(0);
  });
});

test("con una sesión guardada, mientras se verifica no se ve la landing de visitante", async ({ page }) => {
  // Hasta el 2026-12-13 la pantalla de bienvenida tapaba esta espera; sin
  // ella, quien ya tiene cuenta veía «Ingresar» hasta que contestaba el
  // servidor (con Render dormido, varios segundos).
  await blockExternalHosts(page);
  await injectSession(page);
  let soltar!: () => void;
  const contesta = new Promise<void>((r) => (soltar = r));
  await page.route("**/api/v1/auth/me", async (route) => {
    await contesta;
    await route.fulfill({ status: 401, contentType: "application/json", body: "{}" });
  });
  await page.route("**/api/v1/auth/refresh", async (route) => {
    await contesta;
    await route.fulfill({ status: 401, contentType: "application/json", body: "{}" });
  });
  await page.goto("/");
  await expect(page.getByText("Abriendo tu cuenta…")).toBeVisible();
  await expect(page.getByRole("link", { name: "Ingresar" })).toHaveCount(0);
  soltar();
});
