import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, pasarApertura, setTheme, skipSplash } from "./mocks";

/**
 * La landing (components/landing/pase/, «Pase» desde el 2026-12-13,
 * ADR-0037). Lo que se fija acá es lo que tiene que valer siempre: qué es y
 * para quién arriba de todo, que los botones lleven al alta correcta, que
 * los títulos no terminen en punto, que la comanda se imprima sola, que en
 * los dos lados la fila de tarjetas pase y se dé vuelta, que la landing no muestre ni
 * pida planes, que las preguntas frecuentes vayan también en datos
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
  // Bajo los botones no hay más texto (Abril, 2026-12-21): que Oído abre barrio por barrio lo cuenta la primera pregunta.
  await expect(page.locator("[data-landing] .pase-aviso")).toHaveCount(0);
  await expect(inicio).not.toContainText("Abrimos barrio por barrio");
  await expect(page.locator("#cierre")).not.toContainText("Abrimos barrio por barrio");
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

test("el menú del celular: las seis páginas públicas, crear cuenta e iniciar sesión; Esc lo cierra", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  await pasarApertura(page);
  const abrir = page.getByRole("button", { name: "Abrir menú" });
  await expect(abrir).toHaveAttribute("aria-expanded", "false");
  await abrir.click();
  const menu = page.getByRole("dialog", { name: "Menú" });
  // El menú lleva a las seis páginas públicas, no a las secciones de la portada.
  await expect(menu.getByRole("navigation").getByRole("link")).toHaveText(["Cómo funciona", "Para locales", "Para trabajar", "Precios", "Puestos", "Buenos Aires"]);
  await expect(menu.getByRole("link", { name: "Crear cuenta" })).toBeVisible();
  // «Crear cuenta» abre el alta sin rol, que pregunta primero quién sos.
  await expect(menu.getByRole("link", { name: "Crear cuenta" })).toHaveAttribute("href", "/register");
  await expect(menu.getByRole("link", { name: "Ingresar" })).toHaveAttribute("href", "/login");
  // Con el menú abierto, lo de atrás no se toca ni recibe el foco.
  await expect(page.locator("#contenido")).toHaveAttribute("inert", "");
  await page.keyboard.press("Escape");
  await expect(page.locator("#contenido")).not.toHaveAttribute("inert", "");
  await expect(abrir).toBeFocused();
  // Un link del menú lleva a su página.
  await expect(menu.getByRole("navigation").getByRole("link", { name: "Precios" })).toHaveAttribute("href", "/precios");
  await page.locator("#preguntas").scrollIntoViewIfNeeded();
  // Pasado el inicio, «Crear cuenta» queda a mano en el encabezado.
  await expect(page.locator("header").getByRole("link", { name: "Crear cuenta" })).toHaveAttribute("href", "/register");
});

test("ningún título termina en punto", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const titulos = await page
    .locator("[data-landing] :is(h1, h2, h3)")
    .evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()));
  // Siete desde el 2026-12-21: el del inicio, el problema, la comanda, los dos lados, las preguntas y el cierre.
  expect(titulos.length).toBeGreaterThanOrEqual(7);
  expect(titulos.filter((t) => t.endsWith("."))).toEqual([]);
  // Las tarjetas de ejemplo no suman títulos ni links a perfiles inventados.
  await expect(page.locator('[data-landing] a[href^="/workers/"], [data-landing] a[href^="/companies/"]')).toHaveCount(0);
});

test("el encabezado: «Ingresar» y «Crear cuenta», sin repetir los botones del inicio; sobre el tomate del pie, «Crear cuenta» en blanco", async ({ page }) => {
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
  // Sobre el pie tomate «Crear cuenta» pasa a blanco para no perderse (pantalla baja: el pie llega hasta arriba).
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(crear).toHaveCSS("background-color", "rgb(255, 255, 255)");
});

test("en la compu el menú entra por el costado: las páginas adentro, la página atrás y el velo lo cierra", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  await pasarApertura(page);
  const header = page.locator("header");
  // Arriba quedan el «oído», los dos enlaces y el botón del menú; las secciones no.
  await expect(header.getByRole("link", { name: "Cómo funciona" })).toHaveCount(0);
  const abrir = header.getByRole("button", { name: "Abrir menú" });
  await abrir.click();
  const menu = page.getByRole("dialog", { name: "Menú" });
  // El menú lleva a las seis páginas públicas, no a las secciones de la portada.
  await expect(menu.getByRole("navigation").getByRole("link")).toHaveText(["Cómo funciona", "Para locales", "Para trabajar", "Precios", "Puestos", "Buenos Aires"]);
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

/**
 * Medido adentro de la página: los segundos entre que termina la apertura, llega «bartender» y llega
 * «barista» (dos puestos después), y si «mozo» se armó letra por letra con el título ya a la vista.
 */
const ritmoDelTitulo = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ primero: number; dosMas: number; mozoSeArma: boolean }>((resolver) => {
        const titulo = document.querySelector("h1")!;
        const puesto = titulo.querySelector(".pase-mezcla-ancho")!;
        const letras = titulo.querySelector(".pase-mezcla")!;
        let abrio = 0;
        let bartender = 0;
        let mozoSeArma = false;
        const mirar = (ahora: number) => {
          const dice = puesto.getAttribute("data-texto");
          if (!abrio && !document.querySelector(".pase-apertura")) abrio = ahora;
          if (abrio && dice === "mozo" && letras.getAttribute("data-texto") !== "mozo" && Number(getComputedStyle(titulo).opacity) > 0.5) mozoSeArma = true;
          if (!bartender && dice === "bartender") bartender = ahora;
          if (dice === "barista") return resolver({ primero: (bartender - abrio) / 1000, dosMas: (ahora - bartender) / 1000, mozoSeArma });
          requestAnimationFrame(mirar);
        };
        requestAnimationFrame(mirar);
      })
  );

for (const [w, h] of [[390, 844], [844, 390]]) {
  test(`${w}x${h}, celular: el título cambia de puesto enseguida, sin esperar a la comanda ni ir al ritmo de la compu`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await sinSesion(page);
    await page.goto("/");
    await expect(page.locator("h1 .pase-mezcla-ancho")).toHaveAttribute("data-texto", "mozo");
    // Antes el título se leía como fijo y se seguía de largo (Abril, 2026-12-13; Julieta, 2026-12-23).
    // La comanda va más abajo: no hay nada que esperar. Son 2,3 s y 4,4 s; al ritmo de la compu, 3,3 s y 5,2 s.
    const { primero, dosMas, mozoSeArma } = await ritmoDelTitulo(page);
    expect(mozoSeArma).toBe(true);
    expect(primero).toBeLessThan(2.8);
    expect(dosMas).toBeLessThan(4.8);
    // Ni tan rápido que no se llegue a leer: las letras tardan 0,7 s en armarse.
    expect(dosMas).toBeGreaterThan(3);
  });
}

// En 800x600 la comanda tampoco se ve al entrar, pero no es un celular: al bajar acompaña al título.
for (const [w, h] of [[768, 1024], [800, 600], [1280, 800]]) {
  test(`${w}x${h}, tablet o compu: cada puesto del título dura lo de siempre`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await sinSesion(page);
    await page.goto("/");
    expect((await ritmoDelTitulo(page)).dosMas).toBeGreaterThan(4.8);
  });
}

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

/** Dónde cae la cara de cada foto del fondo, sin contar lo que respira: sale de la medida y el corrimiento que calculó el navegador. */
const carasDelFondo = (page: Page) =>
  page.locator("[data-pase-fondo] img").evaluateAll((fotos) =>
    (fotos as HTMLImageElement[]).map((f) => {
      const e = getComputedStyle(f);
      const alto = parseFloat(e.height);
      const ancho = (alto * f.naturalWidth) / f.naturalHeight;
      const v = (n: string) => parseFloat(e.getPropertyValue(n));
      const corrida = parseFloat(e.objectPosition);
      const alta = f.naturalHeight > f.naturalWidth;
      return { foto: f.dataset.foto, x: corrida + v(alta ? "--alta-x" : "--ancha-x") * ancho, y: v("--alta-y") * alto, izquierda: corrida, derecha: corrida + ancho, alto };
    })
  );

for (const [w, h] of [[320, 568], [360, 640], [390, 664], [430, 932], [768, 1024], [844, 390], [1024, 768], [1280, 720], [1440, 900], [1920, 1080]]) {
  test(`${w}x${h}: el título no tapa la cara de ninguna foto del inicio, y la foto cubre la pantalla`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await sinSesion(page);
    await page.goto("/");
    await expect.poll(() => page.locator("[data-pase-fondo] img").evaluateAll((f) => (f as HTMLImageElement[]).every((i) => i.naturalWidth > 0))).toBe(true);
    const titulo = (await page.locator("#inicio h1").boundingBox())!;
    const comanda = await page.locator("#inicio figure").boundingBox();
    const caras = await carasDelFondo(page);
    expect(caras).toHaveLength(6);
    for (const c of caras) {
      expect(c.izquierda, c.foto).toBeLessThanOrEqual(0.5);
      expect(c.derecha, c.foto).toBeGreaterThanOrEqual(w - 0.5);
      expect(c.alto, c.foto).toBeGreaterThanOrEqual(h - 0.5);
      if (w < 640) {
        // Celular: al medio y debajo del título.
        expect(Math.abs(c.x - w / 2), c.foto).toBeLessThan(w * 0.1);
        expect(c.y, c.foto).toBeGreaterThan(titulo.y + titulo.height + 20);
      } else {
        // A la derecha del título; con la comanda al lado, antes de ella.
        expect(c.x, c.foto).toBeGreaterThan(titulo.x + titulo.width + 20);
        if (w >= 1024) expect(c.x, c.foto).toBeLessThan(comanda!.x);
      }
    }
  });
}

test("en la compu, la comanda acompaña al título: cada puesto sale con su pedido, su papel y su sello", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const titulo = page.locator("h1 .pase-mezcla-ancho");
  const figura = page.locator("#inicio figure");
  const papel = figura.locator(".pase-papel");
  for (const [puesto, impreso, cuando, pago] of [
    ["bartender", "Bartender", "Sábado, de 21 a 3 h", "$75.000"],
    ["bachero", "Bachero", "Sábado, de 19 a 24 h", "$65.000"],
  ]) {
    await expect(titulo).toHaveAttribute("data-texto", puesto, { timeout: 25_000 });
    // El pedido de arriba y el papel dicen lo mismo que el título, antes de que cambie de nuevo.
    await expect(figura.locator(".pase-comandera > p")).toContainText(puesto);
    await expect(papel).toContainText(impreso, { timeout: 1500 });
    await expect(papel).toContainText(cuando);
    await expect(papel).toContainText(pago);
    await expect(figura.locator(".pase-sello")).toHaveCSS("opacity", "1", { timeout: 2000 });
    await expect(titulo).toHaveAttribute("data-texto", puesto);
  }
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

/** Baja hasta `cuanto` pantallas adentro del problema (0, recién llegado; 0.8, el mosaico armado). */
const bajarEnElProblema = (page: Page, cuanto: number) =>
  page.evaluate((cuanto) => {
    const y = document.querySelector("#problema")!.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: Math.ceil(y + window.innerHeight * cuanto), behavior: "instant" });
  }, cuanto);

// El mosaico (Julieta, 2026-12-23, con el efecto de Square): el mensaje ocupa la pantalla y se achica hasta ser una tarjeta.
test("el problema va antes de la solución: el mensaje llega como un chat, ocupa la pantalla y al bajar se achica entre la gente que está libre", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const problema = page.locator("#problema");
  const escena = problema.locator(".pase-mosaico-escena");
  const mensaje = problema.locator(".pase-mosaico-mensaje");
  const dicho = mensaje.locator(".pase-mosaico-dicho p");
  const ultima = problema.locator("[data-palabra]").last();
  const caja = () => mensaje.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, ancho: r.width, alto: r.height }; });
  await expect(problema.getByRole("heading", { level: 2 })).toHaveText("¿Y ahora a quién llamás?");
  await expect(mensaje.locator(".pase-mosaico-hora")).toHaveText("Viernes, 20:46");
  await expect(dicho).toHaveText("Martín, mozo Perdón, hoy no llego");
  // Entre el inicio y los dos lados.
  const orden = await page.evaluate(() => {
    const y = (s: string) => document.querySelector(s)!.getBoundingClientRect().top + window.scrollY;
    return [y("#inicio"), y("#problema"), y("[data-pase-lados]")];
  });
  expect(orden[0]).toBeLessThan(orden[1]);
  expect(orden[1]).toBeLessThan(orden[2]);
  // Antes de llegar espera, con el lugar ya tomado. Al llegar, Martín escribe y entra el mensaje, de borde a borde.
  await expect(mensaje).toHaveAttribute("data-chat", "espera");
  await expect(dicho).toHaveCSS("opacity", "0");
  const alto = await problema.evaluate((el) => (el as HTMLElement).offsetHeight);
  expect(alto).toBe(1760);
  await bajarEnElProblema(page, 0);
  await expect(mensaje).toHaveAttribute("data-chat", "corre");
  await expect(dicho).toHaveCSS("opacity", "1");
  await expect(mensaje.locator(".pase-mosaico-puntos")).toHaveCSS("opacity", "0");
  expect(await caja()).toEqual({ x: 0, y: 0, ancho: 1280, alto: 800 });
  await expect(ultima).toHaveCSS("opacity", "0");
  // A mitad de camino ya es una tarjeta grande, y la gente está entrando.
  await bajarEnElProblema(page, 0.35);
  await expect.poll(async () => (await caja()).ancho).toBeLessThan(1000);
  expect((await caja()).ancho).toBeGreaterThan(300);
  await expect(ultima).toHaveCSS("opacity", "0");
  // Armado: el mensaje quedó del tamaño de las otras tarjetas, con el nombre tachado encima, y se lee la pregunta.
  await bajarEnElProblema(page, 0.85);
  await expect(escena).toHaveAttribute("data-paso", "pregunta");
  await expect(ultima).toHaveCSS("opacity", "1");
  const ausente = problema.locator(".pase-mosaico-ausente");
  await expect(ausente).toHaveCSS("opacity", "1");
  const [final, lugar] = [await caja(), (await ausente.boundingBox())!];
  for (const [a, b] of [[final.x, lugar.x], [final.y, lugar.y], [final.ancho, lugar.width], [final.alto, lugar.height]]) expect(Math.abs(a - b)).toBeLessThan(1);
  await expect(mensaje.locator(".pase-mosaico-dicho")).toHaveCSS("opacity", "0");
  // Subiendo se deshace, y la página nunca cambió de alto.
  await bajarEnElProblema(page, 0);
  await expect(escena).toHaveAttribute("data-paso", "mensaje");
  await expect.poll(async () => (await caja()).ancho).toBe(1280);
  await expect(ultima).toHaveCSS("opacity", "0");
  expect(await problema.evaluate((el) => (el as HTMLElement).offsetHeight)).toBe(alto);
});

test("al tocar una cara, la pregunta se convierte en la respuesta, en tiza y con la flecha; la primera contesta sola", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await sinSesion(page);
  await page.goto("/");
  const problema = page.locator("#problema");
  const respuesta = problema.locator(".pase-mosaico-respuesta");
  const pregunta = problema.getByRole("heading", { level: 2 });
  await bajarEnElProblema(page, 0.85);
  // El ejemplo: Lucía contesta sola y después vuelve la pregunta.
  await expect(respuesta).toHaveText("Lucía, a 4 cuadras");
  await expect(respuesta).toHaveText("", { timeout: 6_000 });
  await expect(pregunta).toHaveCSS("opacity", "1");
  const caras = problema.getByRole("button");
  await expect(caras).toHaveCount(5);
  const diego = problema.getByRole("button", { name: "Diego, mozo, 12 turnos hechos" });
  await diego.click();
  await expect(diego).toHaveAttribute("aria-pressed", "true");
  await expect(respuesta).toHaveText("Diego, 12 turnos hechos");
  await expect(pregunta).toHaveCSS("opacity", "0");
  await expect(problema.getByRole("button", { name: "Lucía, moza, a 4 cuadras" }).locator("img")).toHaveCSS("filter", "brightness(0.3)");
  await expect(diego.locator("img")).toHaveCSS("filter", "none");
  // La flecha, entera, y la punta pegada a su foto.
  await expect(problema.locator(".pase-mosaico-flecha path").last()).toHaveCSS("stroke-dashoffset", "0px");
  const punta = (await problema.locator(".pase-mosaico-flecha path").first().boundingBox())!;
  const foto = (await diego.boundingBox())!;
  expect(punta.y - (foto.y + foto.height)).toBeGreaterThanOrEqual(4);
  expect(punta.y - (foto.y + foto.height)).toBeLessThan(14);
  // Otra cara la reemplaza; la misma de nuevo la suelta.
  const abril = problema.getByRole("button", { name: "Abril, bartender, libre hoy" });
  await abril.click();
  await expect(respuesta).toHaveText("Abril, libre hoy");
  await expect(diego).toHaveAttribute("aria-pressed", "false");
  await abril.click();
  await expect(respuesta).toHaveText("");
  await expect(pregunta).toHaveCSS("opacity", "1");
  // Al subir, el mensaje vuelve a crecer y no queda nadie elegido.
  await diego.click();
  await bajarEnElProblema(page, 0.2);
  await expect(diego).toHaveAttribute("aria-pressed", "false");
});

test("con el teclado se llega a las caras: la página baja hasta el mosaico armado", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await sinSesion(page);
  await page.goto("/");
  await bajarEnElProblema(page, 0);
  const primera = page.locator("#problema").getByRole("button").first();
  await page.evaluate(() => document.querySelector<HTMLElement>("#hero-ctas a:last-of-type")!.focus({ preventScroll: true }));
  for (let i = 0; i < 12 && !(await primera.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(primera).toBeFocused();
  await expect(page.locator(".pase-mosaico-escena")).toHaveAttribute("data-paso", "pregunta");
  await expect(primera).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await expect(primera).toHaveAttribute("aria-pressed", "true");
  // Con una elegida, el aro de la que sigue no se apaga con su foto.
  await page.keyboard.press("Tab");
  const segunda = page.locator("#problema").getByRole("button").nth(1);
  await expect(segunda).toBeFocused();
  await expect(segunda.locator("img")).toHaveCSS("filter", "brightness(0.3)");
  await expect(segunda).toHaveCSS("filter", "none");
  await expect(segunda).toHaveCSS("outline-style", "solid");
  // Si sube y el mensaje la tapa, Enter primero la muestra.
  await bajarEnElProblema(page, 0);
  await expect(page.locator(".pase-mosaico-escena")).toHaveAttribute("data-paso", "mensaje");
  await page.keyboard.press("Enter");
  await expect(page.locator(".pase-mosaico-escena")).toHaveAttribute("data-paso", "pregunta");
  await expect(segunda).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".pase-mosaico-flecha path")).toHaveCount(2);
});

test("la página no se mueve sola: ni al tocar una cara antes de que termine de armarse, ni al volver de otra ventana", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await sinSesion(page);
  await page.goto("/");
  const problema = page.locator("#problema");
  const diego = problema.getByRole("button", { name: "Diego, mozo, 12 turnos hechos" });
  const donde = () => page.evaluate(() => Math.round(window.scrollY));
  await bajarEnElProblema(page, 0.66);
  await expect(page.locator(".pase-mosaico-escena")).toHaveAttribute("data-paso", "pregunta");
  const antes = await donde();
  await diego.click();
  await expect(diego).toHaveAttribute("aria-pressed", "true");
  expect(await donde()).toBe(antes);
  // La flecha sigue a la foto, que todavía se está acomodando.
  await bajarEnElProblema(page, 0.85);
  const punta = async () => (await problema.locator(".pase-mosaico-flecha path").first().boundingBox())!.y - (await diego.boundingBox().then((c) => c!.y + c!.height));
  await expect.poll(punta).toBeLessThan(14);
  expect(await punta()).toBeGreaterThanOrEqual(4);
  // Arriba de todo, vuelve de otra ventana: el navegador le devuelve el foco a la cara que tocó.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await diego.evaluate((el) => {
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  });
  await page.evaluate(() => new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(listo))));
  expect(await donde()).toBe(0);
});

test("Lucía contesta sola aunque se haya pasado de largo, y tocarla mientras contesta la deja elegida", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await sinSesion(page);
  await page.goto("/");
  const respuesta = page.locator(".pase-mosaico-respuesta");
  await bajarEnElProblema(page, 4);
  await page.waitForTimeout(2_200);
  await expect(respuesta).toHaveText("");
  await bajarEnElProblema(page, 0.9);
  await expect(respuesta).toHaveText("Lucía, a 4 cuadras");
  // Si se cortó a la mitad, no cuenta como vista.
  await bajarEnElProblema(page, 0);
  await expect(respuesta).toHaveText("");
  await bajarEnElProblema(page, 0.9);
  await expect(respuesta).toHaveText("Lucía, a 4 cuadras");
  const lucia = page.locator("#problema").getByRole("button", { name: "Lucía, moza, a 4 cuadras" });
  await lucia.click();
  await page.waitForTimeout(3_600);
  await expect(respuesta).toHaveText("Lucía, a 4 cuadras");
  await lucia.click();
  await expect(respuesta).toHaveText("");
});

test("la letra tiza respira: lejos de lo que tiene arriba, y con los renglones separados", async ({ page }) => {
  await sinSesion(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [width, height] of [[320, 568], [384, 701], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const m = await page.evaluate(() => {
      const caja = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const renglon = (s: string) => {
        const e = getComputedStyle(document.querySelector(s)!);
        return parseFloat(e.lineHeight) / parseFloat(e.fontSize);
      };
      return {
        titulo: caja("#inicio-titulo").top - caja("#inicio [data-pase-logo]").bottom,
        renglones: ["#inicio-titulo", "#problema-titulo", "#cierre-titulo"].map(renglon),
        botones: caja("#hero-ctas").bottom + window.scrollY,
      };
    });
    const donde = `a ${width}x${height}: ${JSON.stringify(m)}`;
    expect(m.titulo, donde).toBeGreaterThanOrEqual(32);
    expect(Math.min(...m.renglones), donde).toBeGreaterThan(1.1);
    // El aire no se lo sacan a los botones: siguen enteros en la primera pantalla.
    expect(m.botones, donde).toBeLessThanOrEqual(height);
  }
});

test("el problema nunca queda escondido: con la letra muy grande va quieto y entero, y si al cargar ya se ve no se borra", async ({ page }) => {
  await sinSesion(page);
  const mensaje = page.locator(".pase-mosaico-mensaje");
  const dicho = mensaje.locator(".pase-mosaico-dicho p");
  const ultima = page.locator("#problema [data-palabra]").last();
  // Zoom al 400 %: no entra nada fijo. Van uno debajo del otro, con las caras de un tamaño que se puede tocar.
  await page.setViewportSize({ width: 320, height: 256 });
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => (document.documentElement.style.fontSize = "200%")));
  await page.goto("/");
  await expect(page.locator(".pase-mosaico-escena")).toHaveCSS("position", "relative");
  const caras = page.locator("#problema").getByRole("button");
  await caras.first().scrollIntoViewIfNeeded();
  await expect(dicho).toHaveCSS("opacity", "1");
  await expect(ultima).toHaveCSS("opacity", "1");
  for (const cara of await caras.all()) expect((await cara.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  await caras.first().click();
  await expect(page.locator(".pase-mosaico-respuesta")).toHaveText("Diego, 12 turnos hechos");

  // Quien llega subiendo encuentra el mosaico armado, no un hueco.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(mensaje).toHaveAttribute("data-chat", "espera");
  await bajarEnElProblema(page, 1.6);
  await expect(ultima).toHaveCSS("opacity", "1");
  await expect(caras.first()).toHaveCSS("opacity", "1");

  // Cargar con el mensaje ya a la vista: queda como lo mandó el servidor, sin esperar ni volver a escribirse.
  await page.goto("/#problema");
  await page.reload();
  await expect(page.locator(".pase-pasada")).toHaveAttribute("data-listo", "");
  await expect(mensaje).not.toHaveAttribute("data-chat");
  await expect(dicho).toHaveCSS("opacity", "1");
});

test("una idea por pantalla: el mensaje de Martín, la comanda del celular y el cierre la ocupan entera, sin nada cortado", async ({ page }) => {
  await sinSesion(page);
  // Sin animaciones, para medir el lugar final y no una pieza a mitad de su entrada.
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [width, height] of [[1920, 1080], [1280, 720], [768, 1024], [390, 844], [320, 640], [844, 390], [667, 375]]) {
    const medida = `${width} x ${height}`;
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const secciones = [".pase-mosaico-mensaje", "#cierre", ...(width < 640 ? ['section[aria-labelledby="pedilo-titulo"]'] : [])];
    for (const selector of secciones) {
      const m = await page.locator(selector).evaluate((el) => {
        const caja = el.getBoundingClientRect();
        const piezas = [...el.querySelectorAll("h2, p, a, [data-palabra]")].map((x) => x.getBoundingClientRect()).filter((r) => r.width > 0);
        const arriba = Math.min(...piezas.map((r) => r.top)) - caja.top;
        const abajo = caja.bottom - Math.max(...piezas.map((r) => r.bottom));
        return { alto: caja.height / window.innerHeight, arriba, abajo, costado: Math.min(...piezas.map((r) => Math.min(r.left, window.innerWidth - r.right))) };
      });
      expect(m.alto, `${selector} en ${medida}: ocupa la pantalla`).toBeGreaterThanOrEqual(0.999);
      expect(m.alto, `${selector} en ${medida}: no se pasa de la pantalla`).toBeLessThanOrEqual(1.001);
      expect(m.arriba, `${selector} en ${medida}: no queda bajo el encabezado`).toBeGreaterThanOrEqual(64);
      expect(m.abajo, `${selector} en ${medida}: aire abajo`).toBeGreaterThanOrEqual(24);
      // El mensaje va centrado en lo que deja el encabezado, con la hora arriba de todo.
      if (height > 500 && selector === "#cierre") expect(Math.abs(m.arriba - m.abajo), `${selector} en ${medida}: centrado`).toBeLessThanOrEqual(4);
      expect(m.costado, `${selector} en ${medida}: margen a los costados`).toBeGreaterThanOrEqual(15);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), medida).toBeLessThanOrEqual(0);
  }

  // Con la letra del teléfono al doble, el mensaje y la pregunta tampoco se cortan a los costados.
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  const derecha = await page.locator("#problema").evaluate((el) => Math.max(...[...el.querySelectorAll(".pase-mosaico-dicho p, [data-palabra]")].map((x) => x.getBoundingClientRect().right)));
  expect(derecha, "letra al doble en 320 px").toBeLessThanOrEqual(320 - 15);
});

// La foto es un azulejo blanco con flash y la frase va en blanco: que nunca queden una encima de la otra.
const leerElMensaje = async (page: Page, pantallas: number[][], letra: number) => {
  if (letra !== 16) await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: letra, fixed: letra } });
  for (const [width, height] of pantallas) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await bajarEnElProblema(page, 0);
    // Al bajar, la apertura se desvanece arriba de todo: con su velo todavía puesto, el fondo se mide más claro.
    await pasarApertura(page);
    await page.waitForFunction(() => document.querySelector<HTMLImageElement>(".pase-mosaico-foto img")!.naturalWidth > 0);
    await expect(page.locator(".pase-mosaico-dicho p")).toHaveCSS("opacity", "1");
    await expect(page.locator(".pase-mosaico-puntos")).toHaveCSS("opacity", "0");
    const [hora, dicho] = [(await page.locator(".pase-mosaico-hora").boundingBox())!, (await page.locator(".pase-mosaico-dicho p").boundingBox())!];
    expect(dicho.y - hora.y - hora.height, `${width} x ${height}, letra de ${letra}: la hora no pisa el nombre`).toBeGreaterThanOrEqual(0);
    // Sin las letras, para mirar sólo lo que tienen atrás.
    await page.addStyleTag({ content: ".pase-mosaico-dicho p, .pase-mosaico-dicho b, .pase-mosaico-hora { color: transparent !important; animation: none !important; }" });
    // Si la ventana es muy baja la escena no queda fija: bajando, el mensaje se va por detrás del encabezado.
    const fija = await page.locator(".pase-mosaico-escena").evaluate((el) => getComputedStyle(el).position === "sticky");
    for (const cuanto of fija ? [0, 0.3] : [0]) {
      await bajarEnElProblema(page, cuanto);
      await page.evaluate(() => new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(listo))));
      const renglones = await page.evaluate(() => {
        const texto = document.createRange();
        texto.selectNodeContents(document.querySelector(".pase-mosaico-dicho p")!);
        return [...texto.getClientRects()].filter((r) => r.width > 4).map((r) => ({ x: r.left, y: r.top, width: r.width, height: r.height }));
      });
      for (const clip of renglones) {
        const foto = (await page.screenshot({ clip })).toString("base64");
        const contraste = await page.evaluate(async (foto) => {
          const imagen = new Image();
          imagen.src = `data:image/png;base64,${foto}`;
          await imagen.decode();
          const lienzo = Object.assign(document.createElement("canvas"), { width: imagen.width, height: imagen.height });
          const c = lienzo.getContext("2d")!;
          c.drawImage(imagen, 0, 0);
          const { data } = c.getImageData(0, 0, imagen.width, imagen.height);
          const lineal = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
          const luz: number[] = [];
          for (let i = 0; i < data.length; i += 4) luz.push(0.2126 * lineal(data[i]) + 0.7152 * lineal(data[i + 1]) + 0.0722 * lineal(data[i + 2]));
          luz.sort((a, b) => a - b);
          return 1.05 / (luz[Math.floor(luz.length * 0.98)] + 0.05);
        }, foto);
        expect(contraste, `${width} x ${height}, letra de ${letra}, bajando ${cuanto}: ${JSON.stringify(clip)}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
};
for (const letra of [16, 24, 32]) {
  test(`el mensaje de Martín se lee sobre la foto del delantal, entero y mientras se achica, con la letra en ${letra} px`, async ({ page }) => {
    test.slow();
    await sinSesion(page);
    await leerElMensaje(page, [[320, 480], [320, 568], [390, 664], [390, 844], [768, 1024], [480, 480], [600, 600], [640, 600], [844, 390], [1280, 577], [1440, 900]], letra);
  });
}

/** El mosaico armado, en cada pantalla: `letra` es el tamaño de fuente por defecto del navegador. */
const medirElMosaico = async (page: Page, pantallas: number[][], letra = 16) => {
  if (letra !== 16) await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: letra, fixed: letra } });
  for (const [width, height] of pantallas) {
    const medida = `${width} x ${height}, letra de ${letra}`;
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const gente = page.locator(".pase-mosaico-gente");
    const fija = await page.locator(".pase-mosaico-escena").evaluate((el) => getComputedStyle(el).position === "sticky");
    if (fija) {
      await bajarEnElProblema(page, 0.85);
      await expect(page.locator("#problema [data-palabra]").last()).toHaveCSS("opacity", "1");
    } else await gente.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
    const medir = (que: string) =>
      gente.evaluate((el, que) => {
        const caja = el.getBoundingClientRect();
        const tarjetas = [...el.querySelectorAll(".pase-mosaico-tarjeta")].map((x) => ({ r: x.getBoundingClientRect(), cara: x.tagName === "BUTTON" })).filter((t) => t.r.width > 0);
        const palabras = [...el.querySelectorAll(que)].map((x) => x.getBoundingClientRect());
        const seCruzan = (a: DOMRect, b: DOMRect, aire: number) => a.left < b.right + aire && b.left < a.right + aire && a.top < b.bottom + aire && b.top < a.bottom + aire;
        const caras = tarjetas.filter((t) => t.cara).map((t) => t.r);
        // «Tocá una cara», renglón por renglón: el párrafo ocupa todo el ancho.
        const texto = document.createRange();
        texto.selectNodeContents(el.querySelector(".pase-mosaico-ayuda")!);
        const ayuda = [...texto.getClientRects()];
        return {
          palabras: palabras.length,
          pisan: tarjetas.filter((t) => palabras.some((p) => seCruzan(t.r, p, 8))).length,
          chocan: tarjetas.filter((t, i) => tarjetas.some((o, j) => j > i && seCruzan(t.r, o.r, 4))).length,
          costadoDeLasPalabras: Math.min(...palabras.map((p) => Math.min(p.left, window.innerWidth - p.right))),
          ayudaEncima: tarjetas.filter((t) => ayuda.some((a) => seCruzan(t.r, a, 4))).length,
          bajoElEncabezado: Math.min(...tarjetas.map((t) => t.r.top)) - caja.top - 64,
          abajo: caja.bottom - Math.max(...tarjetas.map((t) => t.r.bottom)),
          costadoDeLasCaras: Math.min(...caras.map((r) => Math.min(r.left, window.innerWidth - r.right))),
          caras: caras.length,
          lado: caras[0].width,
          desborde: document.documentElement.scrollWidth - window.innerWidth,
        };
      }, que);
    const m = await medir("[data-palabra]");
    const donde = `${medida}: ${JSON.stringify(m)}`;
    expect(m.pisan, donde).toBe(0);
    expect(m.chocan, donde).toBe(0);
    expect(m.ayudaEncima, donde).toBe(0);
    expect(m.costadoDeLasPalabras, donde).toBeGreaterThanOrEqual(12);
    expect(m.bajoElEncabezado, donde).toBeGreaterThanOrEqual(4);
    expect(m.abajo, donde).toBeGreaterThanOrEqual(4);
    expect(m.costadoDeLasCaras, donde).toBeGreaterThanOrEqual(12);
    expect(m.lado, donde).toBeGreaterThanOrEqual(44);
    if (letra === 16 && width >= 480) expect(m.caras, donde).toBe(height > width ? 5 : height < 500 ? 4 : 7);
    expect(m.desborde, donde).toBeLessThanOrEqual(0);
    for (const cara of await gente.getByRole("button").all()) {
      await cara.click();
      await expect(cara).toHaveAttribute("aria-pressed", "true");
      const t = await medir(".pase-mosaico-respuesta span");
      const deQuien = `${await cara.getAttribute("aria-label")} en ${medida}: ${JSON.stringify(t)}`;
      expect(t.palabras, deQuien).toBe(2);
      expect(t.pisan, deQuien).toBe(0);
      expect(t.costadoDeLasPalabras, deQuien).toBeGreaterThanOrEqual(8);
      await expect(gente.locator("xpath=..").locator(".pase-mosaico-flecha path")).toHaveCount(2);
    }
  }
};
const PANTALLAS = [[320, 568], [344, 882], [390, 664], [390, 844], [768, 1024], [568, 320], [640, 600], [667, 375], [844, 390], [1024, 768], [1280, 577], [1440, 900], [1920, 1080], [2560, 1080]];

for (const [como, reducedMotion] of [["fijo", "no-preference"], ["quieto", "reduce"]] as const) {
  test(`el mosaico ${como} entra entero en cualquier pantalla: nada pisa la pregunta ni las respuestas, y las caras se pueden tocar`, async ({ page }) => {
    test.slow();
    await sinSesion(page);
    await page.emulateMedia({ reducedMotion });
    await medirElMosaico(page, [...PANTALLAS, [320, 300], [400, 360]]);
  });
}

for (const letra of [24, 32]) {
  test(`el mosaico entra entero con la letra del navegador en ${letra} px`, async ({ page }) => {
    await sinSesion(page);
    await medirElMosaico(page, [[360, 801], [390, 844], [768, 1024], [844, 390], [1280, 800], [1280, 1080], [1920, 1080]], letra);
  });
}

// El final de Square (Julieta, 2026-12-22): en la compu y en el celular son dos animaciones distintas.
test("el cierre en la compu: una tarjeta grande apagada que cambia, un rastro que sigue al mouse y se apaga", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await sinSesion(page);
  await page.goto("/");
  const cierre = page.locator("#cierre");
  const tarjetas = cierre.locator(".pase-cierre-tarjetas img");
  await expect(tarjetas).toHaveCount(14);
  expect(await tarjetas.evaluateAll((fotos) => fotos.every((f) => f.getAttribute("alt") === ""))).toBe(true);
  await page.evaluate(() => window.scrollTo(0, document.querySelector("#cierre")!.getBoundingClientRect().top + window.scrollY));
  await expect(cierre).not.toHaveAttribute("data-aro");
  /** Las que se ven: cuál es, cuánto mide y cuánto brilla. */
  const vistas = () =>
    tarjetas.evaluateAll((fotos) =>
      fotos
        .map((f) => ({ src: f.getAttribute("src"), lado: Math.round(f.getBoundingClientRect().width), brillo: +getComputedStyle(f).opacity }))
        .filter((f) => f.brillo > 0.02)
    );
  // Quieto: una sola, grande y apagada. Y va cambiando.
  await expect.poll(async () => (await vistas()).map((v) => [v.lado, +v.brillo.toFixed(2)])).toEqual([[480, 0.3]]);
  const primera = (await vistas())[0].src;
  await expect.poll(async () => (await vistas()).some((v) => v.src !== primera), { timeout: 6000 }).toBe(true);
  // Al mover: varias chicas y ninguna grande.
  await page.mouse.move(300, 200);
  let masALaVez = 0;
  for (let i = 0; i <= 40; i++) {
    await page.mouse.move(300 + i * 20, 200 + Math.sin(i / 6) * 120);
    if (i % 8 === 0) masALaVez = Math.max(masALaVez, (await vistas()).filter((v) => v.lado <= 161).length);
  }
  await expect.poll(async () => (masALaVez = Math.max(masALaVez, (await vistas()).filter((v) => v.lado <= 161).length))).toBeGreaterThanOrEqual(3);
  expect((await vistas()).filter((v) => v.lado > 200 && v.brillo > 0.29)).toEqual([]);
  // Al parar se apagan todas y queda negro; al rato vuelve la grande.
  await expect.poll(vistas, { intervals: [50] }).toEqual([]);
  await expect.poll(async () => (await vistas()).map((v) => v.lado), { timeout: 6000 }).toEqual([480]);
  // Las tarjetas nunca se llevan el clic.
  await expect(cierre.getByRole("link", { name: "Necesito personal" })).toHaveAttribute("href", /register/);
  await cierre.getByRole("link", { name: "Necesito personal" }).click({ trial: true });
});

test.describe("el cierre en el celular", () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [768, 1024]]) {
    test(`las tarjetas forman un aro que gira al bajar y no pisa el título ni los botones, a ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await sinSesion(page);
      await page.goto("/");
      const cierre = page.locator("#cierre");
      await expect(cierre).toHaveAttribute("data-aro", "");
      // Primero entran el título y los botones: suben 20 px al aparecer, y a mitad de camino el roce daba distinto según qué tan rápido cargara la página.
      for (const parte of ["[data-cierre-titulo]", "[data-cierre-botones]"]) {
        await cierre.locator(parte).evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
        await expect
          .poll(() => cierre.locator(`[data-reveal]:has(${parte})`).evaluate((el) => el.dataset.reveal === "shown" && el.getAnimations().length === 0))
          .toBe(true);
      }
      const en = (parte: number) =>
        page.evaluate(async (f) => {
          const c = document.querySelector<HTMLElement>("#cierre")!;
          const arriba = c.getBoundingClientRect().top + window.scrollY;
          window.scrollTo({ top: arriba - window.innerHeight * (1 - f), behavior: "instant" });
          // Hasta que el giro alcanza al scroll.
          const fotos = [...document.querySelectorAll<HTMLElement>(".pase-cierre-tarjetas img")];
          let antes = "";
          for (let i = 0; i < 90; i++) {
            await new Promise((r) => requestAnimationFrame(r));
            const ahora = fotos.map((x) => x.style.transform).join();
            if (ahora === antes && i > 3) break;
            antes = ahora;
          }
          const texto = [...c.querySelectorAll("h2 span, a")].map((x) => x.getBoundingClientRect());
          let roce = 0;
          for (const foto of fotos) {
            const a = foto.getBoundingClientRect();
            for (const b of texto) roce = Math.max(roce, Math.min(Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)));
          }
          return { lugares: antes, roce, desborde: document.documentElement.scrollWidth - window.innerWidth };
        }, parte);
      const momentos = [await en(0.6), await en(0.8), await en(1), await en(1.2)];
      expect(new Set(momentos.map((m) => m.lugares)).size, "gira con el scroll").toBe(4);
      for (const m of momentos) {
        expect(m.roce, "apenas roza").toBeLessThanOrEqual(8);
        expect(m.desborde).toBeLessThanOrEqual(0);
      }
      // Unas prendidas y otras apagadas.
      const brillo = await cierre.locator(".pase-cierre-tarjetas img").evaluateAll((fotos) => fotos.map((f) => +(f as HTMLElement).style.opacity));
      expect(Math.max(...brillo)).toBe(1);
      expect(Math.min(...brillo)).toBe(0);
    });
  }

  test("con «reducir movimiento» el aro queda quieto y el título, a la vista", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await sinSesion(page);
    await page.goto("/");
    const lugares = () => page.locator(".pase-cierre-tarjetas img").evaluateAll((fotos) => fotos.map((f) => (f as HTMLElement).style.transform).join());
    await page.evaluate(() => window.scrollTo(0, document.querySelector("#cierre")!.getBoundingClientRect().top + window.scrollY - 200));
    await expect.poll(lugares).toContain("translate3d");
    const antes = await lugares();
    await page.evaluate(() => window.scrollBy(0, 200));
    await page.waitForTimeout(300);
    expect(await lugares()).toBe(antes);
    await expect(page.locator("#cierre-titulo span").last()).toHaveCSS("opacity", "1");
  });
});

// El efecto de la portada de antiwebslop.com (Julieta, 2026-12-22): primero la frase; después entran, pasan y se van todas las tarjetas.
for (const [width, height] of [[1280, 800], [768, 1024], [390, 844]]) {
  test(`los dos lados: la frase llega sola, las tarjetas la rodean y al final queda el botón, a ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await sinSesion(page);
    await page.goto("/");
    const lados = page.locator("[data-pase-lados]");
    await expect(lados.locator(".pase-pasada")).toHaveAttribute("data-listo", "");
    // Es la única sección que queda fija, y dura lo que tarda en pasar la fila.
    await expect(lados.locator(".pase-pasada-fijo")).toHaveCSS("position", "sticky");
    await expect(lados.locator(".pase-lugar")).toHaveCount(14);
    /** Baja hasta esa parte del tramo fijo (0, recién fija; 1, a punto de soltarse) y mide dos cuadros después. */
    const en = (parte: number) =>
      page.evaluate(async (f) => {
        const p = document.querySelector<HTMLElement>(".pase-pasada")!;
        window.scrollTo(0, p.getBoundingClientRect().top + window.scrollY + (p.offsetHeight - window.innerHeight) * f);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        // La frase, medida por su texto y no por su caja, y la pastilla.
        const texto = document.createRange();
        texto.selectNodeContents(document.querySelector(".pase-pasada-frase:not([inert]) h2")!);
        const frase = texto.getBoundingClientRect();
        const renglones = [...texto.getClientRects()];
        const pastilla = document.querySelector("[data-pase-pastilla]")!.getBoundingClientRect();
        const boton = document.querySelector(".pase-pasada-boton a")!.getBoundingClientRect();
        const cajas = [...document.querySelectorAll(".pase-cuerpo")].map((el) => el.getBoundingClientRect()).filter((r) => r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight);
        const pisa = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        const medio = window.innerWidth / 2;
        const porElCentro = cajas.filter((r) => r.left < medio && r.right > medio);
        return {
          frase: Math.round(frase.top),
          enPantalla: frase.top > 0 && pastilla.bottom < window.innerHeight,
          izquierda: Math.min(...cajas.map((r) => r.left)),
          tarjetas: cajas.length,
          alCentro: [...document.querySelectorAll(".pase-cuerpo")].flatMap((el, i) => {
            const r = el.getBoundingClientRect();
            return r.left < medio && r.right > medio ? [i] : [];
          }),
          arriba: cajas.filter((r) => r.bottom <= frase.top).length,
          abajo: cajas.filter((r) => r.top >= pastilla.bottom).length,
          pisan: cajas.filter((r) => pisa(r, pastilla) || pisa(r, boton)).length,
          // Cuánto se mete una tarjeta por detrás de un renglón.
          roce: Math.max(0, ...cajas.flatMap((r) => renglones.map((l) => Math.min(r.right - l.left, l.right - r.left, r.bottom - l.top, l.bottom - r.top)))),
          seTocan: cajas.filter((a, i) => cajas.some((b, k) => k > i && pisa(a, b))).length,
          crece: Math.max(0, ...porElCentro.map((r) => r.width)) / document.querySelector<HTMLElement>(".pase-lugar")!.offsetWidth,
          boton: Math.round(boton.top - pastilla.bottom),
          botonEnPantalla: boton.bottom <= window.innerHeight,
          preguntas: Math.round(document.querySelector("#preguntas")!.getBoundingClientRect().top - window.innerHeight),
        };
      }, parte);
    // La frase ya se lee, camino a su lugar, y todavía no hay ninguna tarjeta.
    const llegada = await en(-0.09);
    expect(llegada.enPantalla).toBe(true);
    expect(llegada.tarjetas).toBe(0);
    // Cuando queda fija entra la primera, por la derecha.
    const fija = await en(0);
    expect(fija.tarjetas).toBeGreaterThanOrEqual(1);
    expect(fija.izquierda).toBeGreaterThan(width / 2);
    // En todo el recorrido la frase no se mueve, las tarjetas apenas rozan las palabras (como en la referencia), nunca la pastilla ni otra tarjeta, y pasan las catorce por el centro. De los dos lados.
    for (const lado of ["Quiero trabajar", "Necesito personal"]) {
      await lados.locator("[data-pase-pastilla]").getByRole("button", { name: lado }).click();
      await expect(lados.locator(".pase-pasada-fila")).toHaveAttribute("data-caras", lado === "Quiero trabajar" ? "trabajo" : "local");
      await page.waitForTimeout(950);
      const quieta = (await en(0.02)).frase;
      const pasaron = new Set<number>();
      let crece = 0;
      for (let i = 1; i < 40; i++) {
        const m = await en(i / 40);
        crece = Math.max(crece, m.crece);
        expect(m.pisan, `${lado}, a ${i / 40}`).toBe(0);
        expect(m.roce, `${lado}, a ${i / 40}`).toBeLessThanOrEqual(11);
        expect(m.seTocan, `${lado}, a ${i / 40}`).toBe(0);
        expect(Math.abs(m.frase - quieta)).toBeLessThanOrEqual(1);
        m.alCentro.forEach((n) => pasaron.add(n));
      }
      expect(pasaron.size, lado).toBe(14);
      expect(crece, lado).toBeGreaterThan(1.25);
    }
    // A mitad de camino hay arriba y abajo.
    const mitad = await en(0.45);
    expect(mitad.arriba).toBeGreaterThanOrEqual(1);
    expect(mitad.abajo).toBeGreaterThanOrEqual(1);
    // Al final se fueron todas: quedan la frase, la pastilla y el botón, y las preguntas todavía no asoman.
    const final = await en(1);
    expect(final.tarjetas).toBe(0);
    // Con un píxel de redondeo: justo ahí se suelta.
    expect(Math.abs(final.frase - fija.frase)).toBeLessThanOrEqual(1);
    expect(Math.abs(final.boton - 28)).toBeLessThanOrEqual(1);
    expect(final.botonEnPantalla).toBe(true);
    expect(final.preguntas).toBeGreaterThanOrEqual(0);
  });
}

// Una notebook con la ventana baja (Julieta, 2026-12-22: medía 115 px): el borde vacío de la tarjeta pasa por detrás del encabezado o del borde de abajo; el contenido, nunca.
test("los dos lados, en una compu de poca altura: la tarjeta del centro crece y su contenido se ve entero, a 1280x577", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 577 });
  await sinSesion(page);
  await page.goto("/");
  const lados = page.locator("[data-pase-lados]");
  await expect(lados.locator(".pase-pasada")).toHaveAttribute("data-listo", "");
  await expect(lados.locator(".pase-pasada")).toHaveAttribute("data-recorrido", "si");
  for (const [lado, caras] of [["Quiero trabajar", "trabajo"], ["Necesito personal", "local"]]) {
    await lados.locator("[data-pase-pastilla]").getByRole("button", { name: lado }).click();
    await expect(lados.locator(".pase-pasada-fila")).toHaveAttribute("data-caras", caras);
    await page.waitForTimeout(950);
    const m = await page.evaluate(async (cual) => {
      const pista = document.querySelector<HTMLElement>(".pase-pasada")!;
      const desde = pista.getBoundingClientRect().top + window.scrollY;
      const largo = pista.offsetHeight - window.innerHeight;
      const toca = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      const peor = { centro: new Array<number>(14).fill(0), tocanLaPastilla: 0, seTocan: 0, arriba: Infinity, abajo: Infinity };
      for (let i = 0; i <= 120; i++) {
        window.scrollTo(0, desde + (largo * i) / 120);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const encabezado = document.querySelector("header")!.getBoundingClientRect().bottom;
        const pastilla = document.querySelector("[data-pase-pastilla]")!.getBoundingClientRect();
        const cajas = [...document.querySelectorAll(".pase-cuerpo")].map((el, n) => ({ n, el, r: el.getBoundingClientRect() })).filter(({ r }) => r.right > 0 && r.left < window.innerWidth);
        cajas.forEach(({ n, el, r }, k) => {
          if (r.left < window.innerWidth / 2 && r.right > window.innerWidth / 2) peor.centro[n] = Math.max(peor.centro[n], r.width);
          if (toca(r, pastilla)) peor.tocanLaPastilla++;
          if (cajas.some((otra, j) => j > k && toca(r, otra.r))) peor.seTocan++;
          const contenido = el.querySelector(`.pase-cara-${cual} .pase-mini`)!.getBoundingClientRect();
          peor.arriba = Math.min(peor.arriba, contenido.top - encabezado);
          peor.abajo = Math.min(peor.abajo, window.innerHeight - contenido.bottom);
        });
      }
      return { ...peor, centro: Math.min(...peor.centro) };
    }, caras);
    // Las catorce, no sólo la más grande.
    expect(m.centro, lado).toBeGreaterThanOrEqual(180);
    expect(m.tocanLaPastilla, lado).toBe(0);
    expect(m.seTocan, lado).toBe(0);
    expect(m.arriba, `${lado}: el contenido, debajo del encabezado`).toBeGreaterThanOrEqual(0);
    expect(m.abajo, `${lado}: el contenido, dentro de la pantalla`).toBeGreaterThanOrEqual(0);
  }
});

test("los dos lados, en una ventana angosta y apaisada: el botón del final entra cuando la última tarjeta ya se corrió", async ({ page }) => {
  await sinSesion(page);
  // Las dos peores medidas: la pisaba 29 px y 15 px.
  for (const [width, height] of [[861, 670], [900, 660]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const pasada = page.locator(".pase-pasada");
    await expect(pasada).toHaveAttribute("data-listo", "");
    await expect(pasada).toHaveAttribute("data-recorrido", "si");
    const m = await page.evaluate(async () => {
      const pista = document.querySelector<HTMLElement>(".pase-pasada")!;
      const desde = pista.getBoundingClientRect().top + window.scrollY;
      const largo = pista.offsetHeight - window.innerHeight;
      let tocan = 0;
      let seVio = false;
      for (let y = Math.round(largo * 0.75); y <= largo; y += 4) {
        window.scrollTo(0, desde + y);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const b = document.querySelector(".pase-pasada-boton")!.getBoundingClientRect();
        if (b.top >= window.innerHeight) continue;
        seVio = true;
        for (const t of document.querySelectorAll(".pase-cuerpo")) {
          const r = t.getBoundingClientRect();
          if (r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top) tocan++;
        }
      }
      return { tocan, seVio };
    });
    expect(m, `${width}x${height}`).toEqual({ tocan: 0, seVio: true });
  }
});

for (const [ancho, alto] of [
  [1440, 900],
  [390, 844],
]) {
  test(`los dos lados: las fotos de las tarjetas no se piden al abrir la página, y sí antes de llegar (${ancho}x${alto})`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    await page.goto("/");
    const pista = page.locator(".pase-pasada");
    await expect(pista).toHaveAttribute("data-recorrido", "si");
    const pedidas = () =>
      pista.locator("img").evaluateAll((els) => {
        const n = (els as HTMLImageElement[]).filter((el) => el.loading === "eager").length;
        return n === 0 ? "ninguna" : n === els.length ? "todas" : "algunas";
      });
    await page.evaluate(() => new Promise((r) => setTimeout(r, 300)));
    expect(await pedidas()).toBe("ninguna");
    await pista.evaluate((el) => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 1.5 * window.innerHeight, behavior: "instant" }));
    await expect.poll(pedidas).toBe("todas");
  });
}

test("los dos lados: la pastilla cambia la frase y da vuelta las tarjetas, de quienes se postulan a los turnos publicados", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const lados = page.locator("[data-pase-lados]");
  const pastilla = lados.locator("[data-pase-pastilla]");
  const local = pastilla.getByRole("button", { name: "Necesito personal" });
  const trabajo = pastilla.getByRole("button", { name: "Quiero trabajar" });
  const como = page.locator("#como");
  const trabajar = page.locator("#trabajar");
  await pastilla.scrollIntoViewIfNeeded();
  // Arranca del lado del local, sobre el negro de la página.
  await expect(local).toHaveAttribute("aria-pressed", "true");
  await expect(trabajo).toHaveAttribute("aria-pressed", "false");
  await expect(lados).toHaveCSS("background-color", "rgb(10, 10, 10)");
  await expect(como).toBeVisible();
  await expect(trabajar).toBeHidden();
  await expect(como.getByRole("heading", { level: 2 })).toHaveText("Personal gastronómico verificado, cerca de tu local");
  // La frase va sola: sin renglón gris debajo (Abril, 2026-12-21).
  await expect(lados.locator(".pase-pasada-frase p")).toHaveCount(0);
  // Lo que muestran las tarjetas está escrito como lista, para el lector de pantalla.
  await expect(como.getByRole("listitem")).toHaveCount(7);
  await expect(como.getByRole("listitem").first()).toHaveText("Pedís «Necesito un mozo hoy de 21 a 2» y se postulan 4 personas");
  await expect(como.getByRole("listitem").nth(1)).toHaveText("Lucía M., moza, a 4 cuadras, 4,9 en 23 turnos");
  await expect(lados.locator(".pase-lugar").nth(2).locator(".pase-cara-local")).toContainText("Lucía M.");
  // El camino al alta, con el mismo botón del inicio, y sin renglones chicos alrededor (Abril, 2026-12-21).
  await expect(lados.getByRole("link", { name: "Necesito personal" })).toHaveAttribute("href", "/register?rol=comercio");
  await expect(lados).not.toContainText("de ejemplo");
  // Del otro lado: otra frase, los turnos publicados y el otro botón.
  await trabajo.click();
  await expect(trabajo).toHaveAttribute("aria-pressed", "true");
  await expect(local).toHaveAttribute("aria-pressed", "false");
  await expect(lados).toHaveAttribute("data-pase-lados", "trabajo");
  await expect(trabajar).toBeVisible();
  await expect(como).toBeHidden();
  await expect(trabajar.getByRole("heading", { level: 2 })).toHaveText("Encontrá trabajo en gastronomía, por turno y cerca tuyo");
  await expect(trabajar.getByRole("listitem")).toHaveCount(14);
  await expect(trabajar.getByRole("listitem").first()).toHaveText("Bartender en Bar La Vasca. Hoy, de 21 a 2 h, $70.000, a 4 cuadras");
  await expect(lados.locator(".pase-lugar").first().locator(".pase-cara-trabajo")).toContainText("$70.000");
  await expect(lados.getByRole("link", { name: "Quiero trabajar" })).toHaveAttribute("href", "/register?rol=trabajador");
  // Sobre una foto el puesto va en un renglón: el segundo caía donde la foto ya no está apagada y no se leía.
  const renglones = await lados.locator(".pase-mini-llena b").evaluateAll((els) =>
    els.map((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
    })
  );
  expect(renglones.length).toBeGreaterThan(6);
  expect(Math.max(...renglones)).toBe(1);
  // Las fotos ya están pedidas al llegar: no esperan a que cada tarjeta asome por el costado.
  expect(await lados.locator(".pase-pasada-fila img").evaluateAll((els) => (els as HTMLImageElement[]).every((el) => el.loading === "eager"))).toBe(true);
  await expect(lados.getByRole("link", { name: "Necesito personal" })).toHaveCount(0);
  // Sin reloj ni minutos: en la landing se leen como una promesa.
  await expect(lados).not.toContainText(/\d min|\d{2}:\d{2}/);
  // Sin cinta de puestos en ningún ancho (2026-12-21).
  await expect(page.locator(".pase-cinta")).toHaveCount(0);
  // Y de vuelta.
  await local.click();
  await expect(como).toBeVisible();
  await expect(trabajar).toBeHidden();
});

for (const [width, height] of [[1280, 800], [390, 844]]) {
  test(`los dos lados: al tocar la pastilla cambia el color, la frase queda quieta y las tarjetas vuelven a pasar enteras, a ${width}x${height}`, async ({ page }) => {
    // Pedidos de Julieta, 2026-12-22: negro para el local y blanco para quien trabaja, sólo con la pastilla. Y al cambiar
    // de lado no hay que subir para ver las tarjetas: se van y vuelven por el mismo borde, desde la primera.
    const NEGRO = "rgb(10, 10, 10)";
    const BLANCO = "rgb(255, 255, 255)";
    await page.setViewportSize({ width, height });
    await sinSesion(page);
    await page.goto("/");
    const lados = page.locator("[data-pase-lados]");
    await expect(lados.locator(".pase-pasada")).toHaveAttribute("data-recorrido", "si");
    const irA = (parte: number) =>
      page.evaluate((f) => {
        const p = document.querySelector<HTMLElement>(".pase-pasada")!;
        window.scrollTo(0, p.getBoundingClientRect().top + window.scrollY + (p.offsetHeight - window.innerHeight) * f);
      }, parte);
    const mirar = () =>
      page.evaluate(() => {
        const p = document.querySelector<HTMLElement>(".pase-pasada")!;
        const x = [...document.querySelectorAll(".pase-cuerpo")].map((el) => {
          const r = el.getBoundingClientRect();
          return Math.round(r.left + r.width / 2 - window.innerWidth / 2);
        });
        return {
          x,
          parte: -p.getBoundingClientRect().top / (p.offsetHeight - window.innerHeight),
          pastilla: Math.round(document.querySelector("[data-pase-pastilla]")!.getBoundingClientRect().top),
          caras: document.querySelector<HTMLElement>(".pase-pasada-fila")!.dataset.caras,
        };
      });
    // Bajar de punta a punta no cambia el color.
    for (const parte of [0, 0.5, 1]) {
      await irA(parte);
      await expect(lados).toHaveCSS("background-color", NEGRO);
      await expect(lados).toHaveAttribute("data-pase-lados", "local");
    }
    /** Toca un lado estando en `parte` y comprueba que vuelven desde la primera, en su sentido, y que las catorce pasan al seguir bajando. */
    const cambiar = async (boton: string, caras: string, color: string, sentido: 1 | -1, parte: number) => {
      await irA(parte);
      const antes = await mirar();
      // Anota cuadro por cuadro por dónde va la primera tarjeta y con qué cara.
      await page.evaluate(async () => {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const fila = document.querySelector<HTMLElement>(".pase-pasada-fila")!;
        const primera = fila.querySelector(".pase-cuerpo")!;
        const viaje: { x: number; caras?: string }[] = [];
        (window as unknown as { viaje: typeof viaje }).viaje = viaje;
        const anotar = () => {
          const r = primera.getBoundingClientRect();
          viaje.push({ x: r.left + r.width / 2 - window.innerWidth / 2, caras: fila.dataset.caras });
          if (viaje.length < 600) requestAnimationFrame(anotar);
        };
        anotar();
      });
      await lados.locator("[data-pase-pastilla]").getByRole("button", { name: boton }).click();
      await expect(lados).toHaveCSS("background-color", color);
      // La primera queda en el centro y las demás esperan del lado por donde entran.
      await expect.poll(async () => Math.abs((await mirar()).x[0])).toBeLessThanOrEqual(3);
      const ahora = await mirar();
      expect(ahora.caras).toBe(caras);
      // Las de antes siguieron de largo hacia un borde, y las nuevas entraron por ese mismo.
      const viaje = await page.evaluate(() => (window as unknown as { viaje: { x: number; caras?: string }[] }).viaje);
      const seVan = viaje.filter((v) => v.caras !== caras);
      const vuelven = viaje.filter((v) => v.caras === caras);
      expect((seVan[seVan.length - 1].x - seVan[0].x) * sentido).toBeGreaterThan(50);
      expect(vuelven[0].x * sentido).toBeGreaterThan(50);
      expect(Math.abs(ahora.pastilla - antes.pastilla)).toBeLessThanOrEqual(1);
      expect(ahora.x.every((x, i) => i === 0 || Math.sign(x) === sentido)).toBe(true);
      expect(ahora.parte).toBeLessThan(0.35);
      // Hacia abajo, sin volver: pasan las catorce y se van por el otro borde.
      const pasaron = new Set([0]);
      for (let f = ahora.parte; f <= 1; f += 0.02) {
        await irA(f);
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        (await mirar()).x.forEach((x, i) => Math.abs(x) < 60 && pasaron.add(i));
      }
      expect(pasaron.size).toBe(14);
      await irA(1);
      await expect.poll(async () => (await mirar()).x.every((x) => Math.sign(x) === -sentido && Math.abs(x) > width / 2)).toBe(true);
    };
    await cambiar("Quiero trabajar", "trabajo", BLANCO, -1, 0.6);
    await expect(page.locator("header").getByRole("button", { name: "Abrir menú" })).toHaveCSS("color", "rgb(0, 0, 0)");
    // De vuelta, tocándola cuando ya pasaron todas.
    await cambiar("Necesito personal", "local", NEGRO, 1, 1);
  });
}

test("los dos lados, sin recorrido: con «reducir movimiento» o con el celular acostado, la frase y debajo las tarjetas quietas", async ({ page }) => {
  await sinSesion(page);
  const comprobar = async () => {
    await expect(page.locator(".pase-pasada")).toHaveAttribute("data-listo", "");
    await expect(page.locator(".pase-pasada-fijo")).not.toHaveCSS("position", "sticky");
    const { frase, primera } = await page.evaluate(() => ({
      frase: document.querySelector(".pase-pasada-centro")!.getBoundingClientRect().bottom,
      primera: document.querySelector(".pase-lugar")!.getBoundingClientRect().top,
    }));
    expect(primera).toBeGreaterThanOrEqual(frase);
  };
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/");
  await comprobar();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await comprobar();
});

test("los dos lados, con la letra del navegador muy grande: si el recorrido no entra queda quieto, y el botón se ve entero", async ({ page }) => {
  await sinSesion(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
  for (const [width, height] of [[320, 568], [390, 844], [1366, 625]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.locator(".pase-pasada")).toHaveAttribute("data-recorrido", /si|no/);
    const boton = page.locator(".pase-pasada-boton a");
    await boton.focus();
    await boton.scrollIntoViewIfNeeded();
    // Entero y sin nada encima: ni recortado por la sección ni tapado por una tarjeta.
    await expect(boton).toBeInViewport({ ratio: 1 });
    await boton.click({ trial: true });
  }
  // Quieta y con la página abajo: achicar la ventana no la hace saltar, y agrandar sólo el alto trae el recorrido sin recargar.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const pista = page.locator(".pase-pasada");
  await expect(pista).toHaveAttribute("data-recorrido", "no");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const falta = () => page.evaluate(() => Math.round(document.documentElement.scrollHeight - window.innerHeight - window.scrollY));
  await expect.poll(falta).toBeLessThanOrEqual(2);
  await page.setViewportSize({ width: 389, height: 844 });
  await page.waitForTimeout(300);
  expect(await falta()).toBeLessThanOrEqual(60);
  await page.setViewportSize({ width: 1366, height: 625 });
  await expect(pista).toHaveAttribute("data-recorrido", "no");
  await page.setViewportSize({ width: 1366, height: 1000 });
  await expect(pista).toHaveAttribute("data-recorrido", "si");
});

test("/#preguntas cae en las preguntas, y recargar más abajo deja la página donde estaba", async ({ page }) => {
  // La sección de las tarjetas toma su lugar desde el HTML: si creciera al cargar, correría todo lo de abajo.
  await sinSesion(page);
  for (const [width, height] of [[1280, 800], [390, 844]]) {
    await page.setViewportSize({ width, height });
    // Desde una página en blanco, como quien abre el link: recargar justo después de cambiar el ancla puede ganarle al salto.
    await page.goto("about:blank");
    await page.goto("/#preguntas");
    await expect(page.locator(".pase-pasada")).toHaveAttribute("data-recorrido", "si");
    const arriba = () => page.evaluate(() => Math.round(document.querySelector("#preguntas")!.getBoundingClientRect().top));
    await expect.poll(async () => Math.abs(await arriba())).toBeLessThanOrEqual(2);
    await page.evaluate(() => window.scrollBy(0, 300));
    const antes = await arriba();
    await page.reload();
    await expect(page.locator(".pase-pasada")).toHaveAttribute("data-recorrido", "si");
    await expect.poll(async () => Math.abs((await arriba()) - antes)).toBeLessThanOrEqual(2);
  }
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
  await page.getByText("¿Qué pasa si la persona no viene?").click();
  await expect(page.getByText(/elige a otra persona entre quienes se postularon/)).toBeVisible();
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

test("la landing no tiene sección de precios ni pide los planes: lo que se sabe va en «¿Cuánto cuesta?»", async ({ page }) => {
  // Decisión de Julieta, 2026-12-12: los planes para comercios se anuncian
  // más adelante. Desde el 2026-12-21 (pedido de Abril) no hay una sección
  // con «Pronto» como precio: queda lo definido, en una pregunta, y la
  // página `/precios` en el menú.
  await sinSesion(page);
  const pedidos: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/subscription/plans")) pedidos.push(r.url());
  });
  await page.goto("/");
  await expect(page.locator("#precios")).toHaveCount(0);
  const preguntas = page.locator("#preguntas");
  await preguntas.getByText("¿Cuánto cuesta?").click();
  await expect(preguntas.getByText(/Para quien trabaja, es gratis\. Al local no le cobramos comisión por turno/)).toBeVisible();
  await expect(preguntas.getByText(/Durante la beta no se cobra; después va a haber planes mensuales\./)).toBeVisible();
  // Ningún monto de plan.
  await expect(preguntas).not.toContainText("por mes");
  expect(pedidos).toEqual([]);
});

test("el resultado de Google: título y descripción propios", async ({ page }) => {
  // Pedido de Julieta, 2026-12-11: Google mostraba «oído — Personal
  // gastronómico, ya.» y armaba la descripción con la carta («Inicial$9.900
  // por mes…»), con las palabras pegadas.
  await sinSesion(page);
  await page.goto("/");
  // 2026-12-17 (auditoría de SEO y GEO): la búsqueda de los dos públicos y
  // dónde, y la descripción dentro de los ~155 caracteres que muestra Google.
  await expect(page).toHaveTitle("Oído app: personal gastronómico y trabajo por turno en CABA");
  const descripcion = page.locator('meta[name="description"]');
  await expect(descripcion).toHaveAttribute("content", /^Oído conecta locales gastronómicos de CABA con mozos, bartenders, cocineros y más para cubrir turnos\./);
  expect(((await descripcion.getAttribute("content")) ?? "").length).toBeLessThanOrEqual(160);
  // La tarjeta para compartir dice lo mismo y no pierde la imagen.
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Oído app: personal gastronómico y trabajo por turno en CABA");
  await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute("content", /\/og\/oido\.jpg/);
});

test("las preguntas cuentan el arranque en positivo y por toda la Ciudad", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const preguntas = page.locator("#preguntas");
  await expect(preguntas.locator("summary").first()).toHaveText("¿Oído ya está disponible?");
  await preguntas.getByText("¿Oído ya está disponible?").click();
  await expect(preguntas.getByText(/Abrimos barrio por barrio en la Ciudad de Buenos Aires.+te avisamos el día que arranca la tuya\./)).toBeVisible();
  // Julieta, 2026-12-13: sin «todavía no» y sin un barrio primero.
  await expect(preguntas.getByText(/Todavía no|Abrimos primero en Palermo/)).toHaveCount(0);
});

for (const [ancho, alto] of [[390, 844], [1440, 900]] as const) {
  test(`las preguntas van sin título a la vista, en una columna, y la abierta se pinta de gris, a ${ancho}x${alto}`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await sinSesion(page);
    await page.goto("/");
    const seccion = page.locator("#preguntas");
    await seccion.scrollIntoViewIfNeeded();
    // Julieta, 2026-12-23: «ya se sobreentiende». El título queda para los lectores de pantalla.
    const titulo = await seccion.getByRole("heading", { name: "Preguntas frecuentes" }).boundingBox();
    expect(titulo!.width).toBeLessThanOrEqual(1);
    const filas = seccion.locator("details");
    const cajas = await filas.evaluateAll((els) =>
      els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: Math.round(r.x), ancho: Math.round(r.width), arriba: r.top, abajo: r.bottom })),
    );
    // Todas del mismo ancho, centradas y una debajo de la otra.
    expect(new Set(cajas.map((c) => `${c.x}/${c.ancho}`)).size).toBe(1);
    expect(Math.abs(cajas[0].x * 2 + cajas[0].ancho - ancho)).toBeLessThanOrEqual(1);
    for (let i = 1; i < cajas.length; i++) expect(cajas[i].arriba).toBeGreaterThanOrEqual(cajas[i - 1].abajo - 1);
    // El renglón se toca en todo su ancho, también en la punta.
    const sinPintar = "rgba(0, 0, 0, 0)";
    const segunda = filas.nth(1);
    await expect(segunda).toHaveCSS("background-color", sinPintar);
    await segunda.locator("summary").click({ position: { x: cajas[1].ancho - 4, y: 36 } });
    await expect(segunda).toHaveAttribute("open", "");
    await page.mouse.move(1, 1);
    await expect(segunda).not.toHaveCSS("background-color", sinPintar);
    await expect(filas.nth(2)).toHaveCSS("background-color", sinPintar);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

// Hay versiones de Safari que dibujan el `<summary>` como un bloque común aunque se le pida `flex`: el «+» caía abajo de la pregunta (lo vio el diseñador, 2026-12-23).
for (const ruta of ["/", "/como-funciona"]) {
  test(`el «+» de las preguntas queda al costado aunque el navegador no le respete «flex» al renglón, en ${ruta}`, async ({ page }) => {
    await sinSesion(page);
    for (const [width, height] of [[320, 640], [390, 844], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await page.goto(ruta);
      await page.addStyleTag({ content: "summary { display: block !important; }" });
      const renglones = await page.locator("details > summary").evaluateAll((els) =>
        els.map((s) => {
          const caja = s.getBoundingClientRect();
          const mas = [...s.querySelectorAll("svg, [aria-hidden]")].pop()!.getBoundingClientRect();
          return { corrido: Math.abs(mas.y + mas.height / 2 - caja.y - caja.height / 2), alBorde: caja.right - mas.right };
        })
      );
      expect(renglones.length).toBeGreaterThan(3);
      for (const r of renglones) {
        expect(r.corrido, `a ${width}: centrado en el renglón`).toBeLessThanOrEqual(3);
        expect(r.alBorde, `a ${width}: contra el borde derecho`).toBeLessThanOrEqual(26);
      }
    }
  });
}

test("las preguntas con el teclado: el borde de la elegida lleva la misma curva que el gris", async ({ page }) => {
  await sinSesion(page);
  for (const [width, height, curva] of [[390, 844, "16px"], [1280, 800, "24px"]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const filas = page.locator("#preguntas details");
    await filas.first().locator("summary").focus();
    await page.keyboard.press("Tab");
    const elegida = filas.nth(1).locator("summary");
    await expect(elegida).toBeFocused();
    await expect(elegida).toHaveCSS("outline-style", "solid");
    await expect(elegida).toHaveCSS("border-radius", curva);
    await expect(filas.nth(1)).toHaveCSS("border-radius", curva);
  }
});

test("con la letra del navegador muy grande, el botón del menú se ve entero y abre, y los pasos para instalar no se salen del gris", async ({ page }) => {
  await sinSesion(page);
  const cdp = await page.context().newCDPSession(page);
  for (const [width, letra] of [[320, 24], [320, 32], [360, 24], [390, 32]]) {
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: letra, fixed: 13 } });
    await page.setViewportSize({ width, height: 740 });
    const donde = `${width} con la letra a ${letra}`;
    // Arriba de todo va con «Ingresar»; más abajo, con «Crear cuenta», que es más largo.
    for (const lugar of ["/", "/#preguntas"]) {
      await page.goto("about:blank");
      await page.goto(lugar);
      await pasarApertura(page);
      const boton = page.getByRole("button", { name: "Abrir menú" });
      await expect(boton).toBeVisible();
      const caja = (await boton.boundingBox())!;
      expect(caja.width, `${donde}, ${lugar}`).toBeGreaterThanOrEqual(44);
      expect(caja.x + caja.width, `${donde}, ${lugar}`).toBeLessThanOrEqual(width);
      await boton.click();
      // Lo que se guardó arriba está adentro del menú.
      const menu = page.locator("#pase-menu");
      await expect(menu.getByRole("link", { name: "Crear cuenta" })).toBeVisible();
      await expect(menu.getByRole("link", { name: "Ingresar" }).or(menu.getByRole("link", { name: "Iniciar sesión" }))).toBeVisible();
      await page.keyboard.press("Escape");
    }
    const instalar = page.locator("#instalar");
    await instalar.evaluate((e: HTMLDetailsElement) => { e.open = true; });
    const seSale = await instalar.evaluate((e) => {
      const borde = e.getBoundingClientRect().right;
      return Math.max(...[...e.querySelectorAll("dl > div, dd, dd strong")].map((x) => x.getBoundingClientRect().right - borde));
    });
    expect(seSale, donde).toBeLessThanOrEqual(0);
  }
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
  // Recién cargada, el botón todavía no responde: 1 de cada 8 toques se perdía.
  await pasarApertura(page);
  const compartir = page.locator("[data-landing] footer").getByRole("button", { name: "Compartir Oído" });
  await expect(compartir).toHaveText("Compartir");
  await compartir.click();
  const datos = await page.evaluate(() => (window as unknown as { __compartido?: { url: string; text: string } }).__compartido);
  // Con código: las cuentas que lleguen por acá quedan con origen «compartir».
  expect(datos?.url).toBe("https://www.oido.com.ar/?ref=compartir");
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
  expect(decodeURIComponent(abierto ?? "")).toMatch(/ https:\/\/www\.oido\.com\.ar\/\?ref=compartir$/);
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
  // suya: negro en el inicio y en los dos lados, y el papel en las preguntas (ADR-0037).
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(10, 10, 10)");
  await expect(page.locator("[data-pase-lados]")).toHaveCSS("background-color", "rgb(10, 10, 10)");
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
  await page.locator("#preguntas").scrollIntoViewIfNeeded();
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
  // El texto del título (lo que lee un buscador) no repite la palabra que rota.
  expect((await page.getByRole("heading", { level: 1 }).textContent())?.replace(/\s+/g, " ").trim()).toBe("Encontrá tu mozo, bartender, bachero, barista o cocinero");
  // El fondo del inicio: una foto por oficio, decorativas; se ve una sola, la del puesto del título. La del riel ya no está.
  await expect(page.locator('[data-landing] img[src^="/landing/pase/riel-"]')).toHaveCount(0);
  const fondo = page.locator("[data-landing] [data-pase-fondo]");
  await expect(fondo.locator("img")).toHaveCount(6);
  // En el celular van las verticales.
  expect(await fondo.locator("img").evaluateAll((fotos) => fotos.map((f) => new URL((f as HTMLImageElement).currentSrc).pathname))).toEqual(
    ["mozo", "bartender", "bachero", "barista", "cocinero", "moza"].map((o) => `/landing/pase/oficios/${o}-alta.webp`)
  );
  expect(await fondo.locator("img").evaluateAll((fotos) => fotos.every((f) => f.getAttribute("alt") === ""))).toBe(true);
  await expect(fondo).toHaveAttribute("data-oficio", "mozo");
  await expect(fondo.locator('img[data-foto="mozo"]')).toHaveCSS("opacity", "1");
  await expect(fondo.locator('img[data-foto="bartender"]')).toHaveCSS("opacity", "0");
  // Cuando el título pasa a «bartender», la foto lo acompaña.
  await expect(fondo).toHaveAttribute("data-oficio", "bartender", { timeout: 25000 });
  await expect(fondo.locator('img[data-foto="bartender"]')).toHaveCSS("opacity", "1");
  await expect(fondo.locator('img[data-foto="mozo"]')).toHaveCSS("opacity", "0");
  // El cierre tapa el fondo: es negro, con sus propias tarjetas.
  await expect(page.locator("#cierre")).toHaveCSS("background-color", "rgb(10, 10, 10)");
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
    // El problema, armado entero de entrada.
    await expect(page.locator(".pase-mosaico-escena")).toHaveCSS("position", "relative");
    await expect(page.locator(".pase-mosaico-dicho p")).toHaveCSS("opacity", "1");
    await expect(page.locator("#problema [data-palabra]").last()).toHaveCSS("opacity", "1");
    await expect(page.locator("#problema").getByRole("button").first()).toHaveCSS("opacity", "1");
    // Los dos lados: la frase y, debajo, las tarjetas quietas en grilla. Nada pasa ni queda fijo.
    const lados = page.locator("[data-pase-lados]");
    await lados.locator("[data-pase-pastilla]").scrollIntoViewIfNeeded();
    await expect(lados.locator(".pase-pasada-fijo")).toHaveCSS("position", "static");
    await expect(lados.locator(".pase-pasada-fila")).toHaveCSS("transform", "none");
    await expect(lados.locator(".pase-lugar")).toHaveCount(14);
    await expect(lados.locator(".pase-lugar").first()).toBeVisible();
    // Sin reloj ni minutos: en la landing se leen como una promesa.
    await expect(lados).not.toContainText(/\d min|\d{2}:\d{2}/);
    // La palabra del título no cambia.
    await page.waitForTimeout(600);
    await expect(page.locator("#inicio h1")).toContainText("mozo");
    // Ningún bloque queda esperando su entrada.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator('[data-reveal="pending"]')).toHaveCount(0);
    // Ninguna sección queda fijada (el único `sticky` es el encabezado).
    const sticky = await page.evaluate(
      () =>
        Array.from(document.querySelectorAll("[data-landing] :is(section, [data-pase-lados]) *")).filter(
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

test("a 320 px, la frase y la pastilla de los dos lados entran en la pantalla", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await sinSesion(page);
  await page.goto("/");
  const pastilla = page.locator("[data-pase-pastilla]");
  await pastilla.scrollIntoViewIfNeeded();
  for (const pieza of [pastilla, page.locator("#como h2")]) {
    const caja = (await pieza.boundingBox())!;
    expect(caja.x).toBeGreaterThanOrEqual(0);
    expect(caja.x + caja.width).toBeLessThanOrEqual(320);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("la apertura se ve una vez por visita y termina siendo la portada", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const telon = page.locator(".pase-apertura");
  await expect(telon).toHaveAttribute("data-estado", "abriendo");
  await expect(telon.locator("img")).toHaveCount(4);
  await expect(telon).toHaveCount(0, { timeout: 6_000 });
  // La foto que creció es el fondo del inicio, sin recorte ni corrimiento.
  const fondo = page.locator("[data-pase-fondo]");
  await expect(fondo).toHaveCSS("clip-path", "none");
  await expect(fondo).toHaveCSS("transform", "none");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // Al recargar no vuelve a taparse.
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-sin-apertura", "");
  await expect(telon).toBeHidden();
});

test("un link a una sección no pasa por la apertura", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/#trabajar");
  await expect(page.locator("html")).toHaveAttribute("data-sin-apertura", "");
  await expect(page.locator(".pase-apertura")).toBeHidden();
});

test("la apertura no hace esperar: con el teclado termina ahí", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  await expect(page.locator(".pase-apertura")).toHaveAttribute("data-estado", "abriendo");
  await page.keyboard.press("Tab");
  // Entera dura 2,1 s: si no se cortara, seguiría ahí.
  await expect(page.locator(".pase-apertura")).toHaveCount(0, { timeout: 700 });
  await expect(page.locator("html")).not.toHaveAttribute("data-pase-abriendo", "");
  await expect(page.locator("[data-pase-fondo]")).toHaveCSS("clip-path", "none");
  // Y el texto ya está: no entra con sus esperas de siempre.
  await expect(page.locator(".pase-entra:has(#hero-ctas)")).toHaveCSS("opacity", "1", { timeout: 600 });
});

test.describe("la apertura, con el dedo", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  for (const estado of ["telon", "abriendo"]) {
    test(`un toque en «${estado}» la saca y no aprieta el botón que está tapado`, async ({ page }) => {
      await sinSesion(page);
      if (estado === "telon") await page.route("**/landing/pase/apertura/*.webp", () => {});
      await page.addInitScript(() => {
        // Si la apertura frena el toque (en `window`), acá no llega.
        document.addEventListener("click", (e) => {
          if ((e.target as Element).closest("a, button")) document.documentElement.dataset.apretado = "";
        }, true);
      });
      await page.goto("/", { waitUntil: "domcontentloaded" });
      const telon = page.locator(".pase-apertura");
      await expect(telon).toHaveAttribute("data-estado", estado);
      await expect(page.locator(".pase-pasada")).toHaveAttribute("data-listo", "");
      const boton = (await page.locator("#hero-ctas a").first().boundingBox())!;
      const punto = { x: boton.x + boton.width / 2, y: boton.y + boton.height / 2 };
      // Un dedo de verdad queda apoyado un momento: el clic llega cuando ya se cortó.
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [punto] });
      await page.waitForTimeout(150);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      // El texto entra ya, sin esperar su turno: si no, el toque siguiente aprieta un botón que no se ve.
      await expect(page.locator(".pase-entra:has(#hero-ctas)")).toHaveCSS("opacity", "1", { timeout: 350 });
      await expect(telon).toHaveCount(0, { timeout: 1_000 });
      await page.waitForTimeout(350);
      await expect(page.locator("html")).not.toHaveAttribute("data-apretado", "");
      await expect(page).toHaveURL(/\/$/);
      // El siguiente toque ya anda.
      await page.locator("#hero-ctas a").first().tap();
      await expect(page).toHaveURL(/\/register/);
    });
  }

  test("quien toca durante la apertura ve armarse a «mozo» con el título, no un rato después", async ({ page }) => {
    await sinSesion(page);
    await page.goto("/");
    await expect(page.locator(".pase-apertura")).toHaveAttribute("data-estado", "abriendo");
    // Que termine el armado que tapa la apertura (0,7 s): si no, se empalma con el que se tiene que ver. Ella dura 2,1 s.
    await page.waitForTimeout(900);
    // Cuadros, con el título a la vista: cuántos se mezcló y cuántos estuvo «mozo» quieto antes de volver a mezclarse.
    const mozo = page.evaluate(
      () =>
        new Promise<{ mezclado: number; quietoAntes: number }>((resolver) => {
          const titulo = document.querySelector("h1")!;
          const letras = titulo.querySelector(".pase-mezcla")!;
          let desde = 0;
          let quieto = 0;
          let mezclado = 0;
          let quietoAntes = 0;
          const mirar = (ahora: number) => {
            if (Number(getComputedStyle(titulo).opacity) > 0.5) {
              desde ||= ahora;
              if (letras.getAttribute("data-texto") === "mozo") quieto += 1;
              else {
                mezclado += 1;
                quietoAntes = Math.max(quietoAntes, quieto);
                quieto = 0;
              }
              if (ahora - desde > 1_500) return resolver({ mezclado, quietoAntes });
            }
            requestAnimationFrame(mirar);
          };
          requestAnimationFrame(mirar);
        })
    );
    await page.touchscreen.tap(195, 500);
    const { mezclado, quietoAntes } = await mozo;
    expect(mezclado).toBeGreaterThan(3);
    // No es cero: una letra al azar puede acertar y formar «mozo» por un cuadro.
    expect(quietoAntes).toBeLessThan(4);
  });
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
    // El problema se lee entero, sin esperar.
    await expect(page.locator(".pase-mosaico-escena")).toHaveCSS("position", "relative");
    await expect(page.locator(".pase-mosaico-dicho p")).toContainText("Perdón, hoy no llego");
    await expect(page.locator(".pase-mosaico-dicho p")).toHaveCSS("opacity", "1");
    await expect(page.locator("#problema [data-palabra]").last()).toHaveCSS("opacity", "1");
    await expect(page.locator("#problema").getByRole("button").first()).toHaveCSS("opacity", "1");
    // Sin tarjetas, los ejemplos se leen como lista.
    await expect(page.locator("#trabajar li")).toHaveCount(14);
    await expect(page.locator("#trabajar li").first()).toBeVisible();
    // Las preguntas se abren igual (details/summary) y nada espera su entrada.
    await expect(page.locator("#preguntas summary")).toHaveCount(5);
    await page.getByText("¿Cuánto cuesta?").click();
    await expect(page.getByText(/el turno se lo paga directo a quien trabajó/)).toBeVisible();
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
