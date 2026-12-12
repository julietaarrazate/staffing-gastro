import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, setTheme, skipSplash } from "./mocks";

/**
 * La landing (components/landing/, "cielo" desde el 2026-10-18). Lo que se
 * fija acá es lo que tiene que valer siempre: qué es y para quién arriba de
 * todo, que los botones lleven al alta correcta, que los títulos no terminen
 * en punto, que la comanda lea un pedido escrito como se habla, que los
 * precios estén aunque el backend no conteste, que las preguntas frecuentes
 * vayan también en datos estructurados, que no haya scroll horizontal a
 * 390px y que con "reducir movimiento" esté todo a la vista.
 */

async function sinSesion(page: Page, planes?: { status: number; body?: unknown }) {
  await skipSplash(page);
  await blockExternalHosts(page);
  // Catch-all primero: Playwright resuelve las rutas al revés (gana la última).
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" })
  );
  if (planes) {
    await page.route("**/api/v1/subscription/plans/public", (route) =>
      route.fulfill({
        status: planes.status,
        contentType: "application/json",
        body: JSON.stringify(planes.body ?? {}),
      })
    );
  }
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
  const inicio = page.locator(".landing-hero");
  await expect(inicio.getByText("Personal gastronómico por turno en Buenos Aires.")).toBeVisible();
  await expect(inicio.locator(".landing-bajada")).toHaveCount(1);
  // El aviso de la apertura, en el inicio y en el cierre.
  for (const zona of [inicio, page.locator("#cierre")]) {
    await expect(zona.getByText("Abrimos primero en Palermo. Dejá tu perfil y te avisamos.")).toBeVisible();
  }
  // Nada promete tiempos (decisión del 2026-11-18).
  await expect(page.locator("[data-landing]").getByText(/\bminutos?\b|\bmin\b/i)).toHaveCount(0);
  await expect(page.getByText(/Conseguí un reemplazo en minutos/)).toHaveCount(0);
  await expect(page.getByText(/Publicar tu primer turno es gratis/)).toHaveCount(0);
  // El Navbar de la app no se muestra en "/" sin sesión: la landing trae el
  // suyo, con "Ingresar" y "Crear cuenta" siempre a la vista.
  const header = page.locator("header");
  await expect(header.getByRole("link", { name: "Ingresar" })).toBeVisible();
  await expect(header.getByRole("link", { name: "Crear cuenta" })).toHaveAttribute("href", "/register");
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

test("el encabezado lleva a la sección de quien trabaja y muestra el botón al pasar el hero", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await sinSesion(page);
  await page.goto("/");
  const pedir = page.locator("header").getByRole("link", { name: "Necesito personal" });
  await expect(pedir).toHaveCount(0); // escondido: fuera del árbol accesible
  await page.locator("header").getByRole("link", { name: "Para trabajar" }).click();
  await expect(page).toHaveURL(/#trabajar$/);
  await expect(page.getByRole("heading", { level: 2, name: /Turnos cerca tuyo/ })).toBeInViewport();
  await expect(page.locator("header").getByRole("link", { name: "Necesito personal" })).toHaveAttribute(
    "href",
    "/register?rol=comercio"
  );
  await expect(page.locator("#trabajar").getByRole("link", { name: "Crear mi perfil gratis" })).toHaveAttribute(
    "href",
    "/register?rol=trabajador"
  );
});

test("la comanda lee el pedido escrito como se habla", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  // Desde la tanda 2 (2026-12-12) la impresora vive en el inicio.
  const comanda = page.locator(".landing-hero .landing-maquina");
  await comanda.scrollIntoViewIfNeeded();
  const campo = comanda.getByLabel("¿Otro pedido? Escribilo como lo dirías");
  await campo.click();
  await campo.fill("dos bartenders el sábado de 20 a 3, 80 mil");
  await comanda.getByRole("button", { name: "Pedir" }).click();
  await expect(comanda.locator("dd")).toHaveText(["2 × Bartender", "Sábado · 20:00 – 03:00", "$80.000"]);
  // Sin puesto no imprime: pide que lo diga.
  await campo.fill("hola, necesito alguien");
  await campo.press("Enter");
  await expect(comanda.getByRole("status")).toContainText("Decí qué puesto necesitás");
  await expect(comanda.locator("dd").first()).toHaveText("2 × Bartender");
  // Un puesto de los botones, escrito, marca su botón y la palabra del título.
  await campo.fill("necesito un barista el domingo");
  await campo.press("Enter");
  await expect(comanda.getByRole("button", { name: "Barista" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("h1 .landing-palabra")).toHaveText("barista");
});

test("la impresora del inicio: elegís un puesto y sale su comanda, sin mover la página", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const maquina = page.locator(".landing-hero .landing-maquina");
  // No imprime sola: al cargar ya está la de mozo, quieta.
  await expect(maquina.getByRole("button", { name: "Mozo/a" })).toHaveAttribute("aria-pressed", "true");
  await expect(maquina.locator("dd")).toHaveText(["Mozo/a", "Hoy · 21:00 – 02:00", "$70.000"]);
  expect(await maquina.locator(".landing-comanda").evaluate((el) => el.getAnimations().length)).toBe(0);
  // El botón de cocina imprime el puesto como dice el botón.
  await maquina.getByRole("button", { name: "Cocinero/a" }).click();
  await expect(maquina.locator("dd").first()).toHaveText("Cocinero/a");
  await maquina.getByRole("button", { name: "Mozo/a" }).click();
  const medir = () =>
    page.evaluate(() => ({
      inicio: Math.round(document.querySelector(".landing-hero")!.getBoundingClientRect().height),
      papel: Math.round(document.querySelector("[data-comanda]")!.getBoundingClientRect().height),
    }));
  const antes = await medir();
  // Elegir otro a mitad de la impresión la corta y sale la nueva.
  await maquina.getByRole("button", { name: "Bachero/a" }).click();
  await page.waitForTimeout(150);
  await maquina.getByRole("button", { name: "Bartender" }).click();
  await expect(maquina.locator("dd")).toHaveText(["Bartender", "Hoy · 20:00 – 03:00", "$85.000"]);
  await expect(page.locator("h1 .landing-palabra")).toHaveText("bartender");
  await expect(maquina.getByRole("button", { name: "Bachero/a" })).toHaveAttribute("aria-pressed", "false");
  // Entera en menos de un segundo: a los 0,9 s no queda nada animándose.
  await page.waitForTimeout(900);
  expect(
    await maquina.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length)
  ).toBe(0);
  // El papel tiene el alto reservado: imprimir no mueve nada.
  expect(await medir()).toEqual(antes);
  // Un pedido escrito con un puesto largo tampoco (el renglón sí crece si
  // el texto escrito no entra: eso lo mueve quien escribe).
  const campo = maquina.getByLabel("¿Otro pedido? Escribilo como lo dirías");
  await campo.fill("un encargado de salón");
  await campo.press("Enter");
  await expect(maquina.locator("dd").first()).toHaveText("Encargado/a de salón");
  await page.waitForTimeout(900);
  expect(await medir()).toEqual(antes);
});

test("«Para trabajar» va antes de los precios, con caras y turnos con el pago a la vista", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const orden = await page.locator("[data-landing] > section[id]").evaluateAll((els) => els.map((el) => el.id));
  expect(orden.indexOf("trabajar")).toBeGreaterThan(-1);
  expect(orden.indexOf("trabajar")).toBeLessThan(orden.indexOf("precios"));
  // La sección «Pedilo como lo dirías» quedó fundida en el inicio.
  await expect(page.locator("#como")).toHaveCount(0);
  const trabajar = page.locator("#trabajar");
  await expect(trabajar.locator(".landing-cara")).toHaveCount(3);
  await expect(trabajar.locator(".landing-turnos li")).toHaveCount(3);
  await expect(trabajar.locator(".landing-turno-pago").first()).toHaveText("$70.000");
  // El botón fuerte del inicio y el ámbar del cierre son «Quiero trabajar».
  await expect(page.locator("#hero-ctas a").first()).toHaveText(/Quiero trabajar/);
  await expect(page.locator("#hero-ctas a").first()).toHaveClass(/landing-btn-primario/);
  await expect(page.locator("#cierre .landing-btn-ambar")).toHaveText(/Quiero trabajar/);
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
  // La cuenta oficial de Instagram va declarada para los buscadores.
  expect(marca.sameAs).toEqual(["https://www.instagram.com/oidoapp/"]);
  // Se abre sin JavaScript (details/summary).
  await page.getByText("¿Qué pasa si no viene?").click();
  await expect(page.getByText(/elegís a otra persona de las que se postularon/)).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /oido\.com\.ar\/?$/);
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

test("los precios salen de la API cuando contesta", async ({ page }) => {
  await sinSesion(page, {
    status: 200,
    body: {
      plans: [
        { code: "inicial", name: "Inicial", price_ars: 9900, max_turnos_mes: 5, features: ["Hasta 5 turnos publicados por mes"] },
        { code: "basico", name: "Básico", price_ars: 21500, max_turnos_mes: 15, features: ["Hasta 15 turnos publicados por mes"] },
        { code: "pro", name: "Pro", price_ars: 47000, max_turnos_mes: null, features: ["Turnos publicados ilimitados", "Destacado en el feed"] },
      ],
    },
  });
  await page.goto("/#precios");
  const precios = page.locator("#precios");
  await expect(precios).toContainText("$21.500");
  await expect(precios).toContainText("$47.000");
  // La carta (2026-11-18): cada plan es un plato que se elige, y el camino
  // al alta es un solo botón que lleva el plan elegido. Sale el Básico.
  const empezar = precios.getByRole("link", { name: /^Empezar con / });
  await expect(empezar).toHaveCount(1);
  await expect(empezar).toHaveAccessibleName("Empezar con Básico");
  await expect(precios.getByRole("button", { name: /Básico/ })).toHaveAttribute("aria-pressed", "true");
  const pizarra = precios.locator(".landing-pizarra");
  await expect(pizarra).toContainText("$21.500");
  for (const [nombre, code, tope] of [
    ["Inicial", "inicial", "hasta 5 turnos por mes"],
    ["Pro", "pro", "turnos sin tope"],
    ["Básico", "basico", "hasta 15 turnos por mes"],
  ]) {
    const plato = precios.getByRole("button", { name: new RegExp(`^${nombre}`) });
    await plato.click();
    await expect(plato).toHaveAttribute("aria-pressed", "true");
    await expect(precios.getByRole("button", { pressed: true })).toHaveCount(1);
    await expect(empezar).toHaveAccessibleName(`Empezar con ${nombre}`);
    await expect(empezar).toHaveAttribute("href", `/register?rol=comercio&plan=${code}`);
    // La pizarra escribe el plan elegido, con su tope y sin comisión.
    await expect(pizarra).toContainText(tope);
    await expect(pizarra).toContainText("comisión por turno: $0");
  }
});

test("el resultado de Google: título y descripción propios, y los planes fuera del recorte", async ({ page }) => {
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
  const precios = page.locator("#precios");
  await expect(precios).toHaveAttribute("data-nosnippet", "");
  // Como texto, nombre, precio y detalle van separados.
  const platos = await precios.locator(".landing-plato").allTextContents();
  expect(platos[0]).toMatch(/^Inicial: \$\s?9\.900 por mes\. \S/);
  expect(platos[1]).toMatch(/^Básico, sugerencia de la casa: \$/);
});

test("un plan incompleto de la API no tira la carta, y a 320 px el nombre no pisa el precio", async ({ page }) => {
  // La revisión del 2026-11-18 encontró las dos cosas: sin `features` se caía
  // la sección entera, y a 320 px el nombre en brocha se encimaba al precio.
  await page.setViewportSize({ width: 320, height: 700 });
  await sinSesion(page, {
    status: 200,
    body: {
      plans: [
        { code: "inicial", name: "Inicial", price_ars: 9900, max_turnos_mes: 5 },
        { code: "basico", name: "Básico", price_ars: 20000, features: ["Soporte prioritario"] },
      ],
    },
  });
  await page.goto("/#precios");
  const precios = page.locator("#precios");
  await expect(precios.getByRole("button", { name: /por mes/ })).toHaveCount(2);
  // Sin `max_turnos_mes`, la pizarra lo escribe como sin tope.
  await expect(precios.locator(".landing-pizarra")).toContainText("turnos sin tope");
  const cajas = await precios.locator(".landing-plato").evaluateAll(medirPlatos);
  expect(cajas.length).toBe(2);
  for (const c of cajas) {
    expect(c.nombre.alto).toBeGreaterThan(0);
    expect(c.precio.arriba).toBeGreaterThanOrEqual(c.nombre.abajo - 1);
  }
});

/** Las cajas de cada plato de la carta. El nombre se mide por su texto: hasta
 *  599 px `.landing-plato-nombre` es `display: contents` y no tiene caja. */
function medirPlatos(platos: Element[]) {
  const caja = (r: DOMRect) => ({
    izq: Math.round(r.left),
    der: Math.round(r.right),
    arriba: Math.round(r.top),
    abajo: Math.round(r.bottom),
    alto: Math.round(r.height),
  });
  return platos.map((plato) => {
    const texto = document.createRange();
    texto.selectNodeContents(plato.querySelector(".landing-plato-nombre")!.firstChild!);
    const nota = plato.querySelector(".landing-plato-casa");
    return {
      plato: caja(plato.getBoundingClientRect()),
      nombre: caja(texto.getBoundingClientRect()),
      precio: caja(plato.querySelector(".landing-plato-precio")!.getBoundingClientRect()),
      nota: nota ? caja(nota.getBoundingClientRect()) : null,
      detalle: caja(plato.querySelector(".landing-plato-detalle")!.getBoundingClientRect()),
    };
  });
}

// Crítica de la landing del 2026-12-12 (Impeccable, 23 de 32): lo que se
// arregló en la primera tanda y no tiene que volver.
for (const ancho of [320, 360, 380, 381, 390, 430, 599, 600, 768, 1024, 1440]) {
  test(`a ${ancho} px «sugerencia de la casa» queda dentro de su plato y no toca el precio`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await sinSesion(page);
    await page.goto("/#precios");
    const cajas = await page.locator("#precios .landing-plato").evaluateAll(medirPlatos);
    const basico = cajas.find((c) => c.nota);
    expect(basico).toBeTruthy();
    const { plato, nota, precio, nombre } = basico!;
    expect(nota!.izq).toBeGreaterThanOrEqual(plato.izq);
    expect(nota!.der).toBeLessThanOrEqual(plato.der);
    // Ni la nota ni el nombre se pisan con el precio.
    type Caja = typeof plato;
    const sePisan = (a: Caja, b: Caja) => !(a.der <= b.izq || a.izq >= b.der || a.abajo <= b.arriba || a.arriba >= b.abajo);
    expect(sePisan(nota!, precio)).toBe(false);
    expect(nombre.der <= precio.izq || precio.arriba >= nombre.abajo - 1).toBe(true);
    // En todos los platos, con nota o sin ella, el detalle va debajo del precio
    // (a 320 px se colaba arriba en los platos sin nota).
    expect(cajas.length).toBeGreaterThanOrEqual(3);
    for (const c of cajas) expect(c.detalle.arriba).toBeGreaterThanOrEqual(c.precio.abajo - 2);
  });
}

for (const [ancho, alto] of [
  [390, 844],
  [1440, 900],
] as const) {
  test(`a ${ancho} px: botones de 44 px, ningún texto de menos de 12 px y las escenas rotuladas`, async ({ page }) => {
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
    // Las dos escenas de ejemplo lo dicen, y la oferta no nombra «Tu bar».
    await expect(page.locator(".landing-mapa-con-rotulo .landing-rotulo")).toHaveText("Así se ve en la app");
    await expect(page.locator("#trabajar .landing-rotulo")).toHaveText("Así se ve en la app");
    await expect(page.locator(".landing-maquina .landing-rotulo")).toHaveText("Así se ve en la app");
    await expect(page.locator("#trabajar")).toContainText("Bar El Fileteado · Hoy, de 21 a 2 h");
    await expect(page.locator("#trabajar")).not.toContainText("Tu bar");
    // La pizarra ya no lleva la cuenta de turnos en palitos.
    await expect(page.locator("#precios .landing-pizarra svg")).toHaveCount(0);
  });
}

test("las preguntas dicen que todavía no abrió y por dónde empieza", async ({ page }) => {
  await sinSesion(page);
  await page.goto("/");
  const preguntas = page.locator("#preguntas");
  await expect(preguntas.locator("summary").first()).toHaveText("¿Ya funciona?");
  await preguntas.getByText("¿Ya funciona?").click();
  await expect(preguntas.getByText(/Todavía no hay turnos publicados/)).toBeVisible();
  await preguntas.getByText("¿Cuándo abre?").click();
  await expect(preguntas.getByText(/todavía no tenemos fecha confirmada/)).toBeVisible();
  await preguntas.getByText("¿En qué zonas funciona?").click();
  await expect(preguntas.getByText(/Abrimos primero en Palermo y después seguimos/)).toBeVisible();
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

test("si la API de precios falla, la carta sigue estando (respaldo)", async ({ page }) => {
  await sinSesion(page, { status: 500 });
  await page.goto("/#precios");
  const precios = page.locator("#precios");
  await expect(precios).toContainText("$20.000");
  await expect(precios).toContainText("$45.000");
  // Lo que suma cada plan, los tres platos y el botón del elegido.
  await expect(precios).toContainText("Soporte por email");
  await expect(precios.getByRole("button", { name: /por mes/ })).toHaveCount(3);
  await expect(precios.getByRole("link", { name: "Empezar con Básico" })).toHaveAttribute(
    "href",
    "/register?rol=comercio&plan=basico"
  );
});

test("con el tema oscuro elegido, la landing mantiene su paleta propia", async ({ page }) => {
  await setTheme(page, "dark");
  await sinSesion(page);
  await page.goto("/");
  // La app sí se oscurece (data-theme="dark" en <html>); la landing fija la
  // suya: blanco con cielo celeste y el ámbar de siempre (2026-10-18).
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const fondo = await page
    .locator("[data-landing]")
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(fondo).toBe("rgb(255, 255, 255)");
});

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36";

test.describe("instalar en iPhone", () => {
  test.use({ userAgent: IPHONE_UA, viewport: { width: 390, height: 844 }, hasTouch: true });

  test("muestra los dos caminos, primero Safari: Compartir y Agregar a inicio", async ({ page }) => {
    await sinSesion(page);
    await page.goto("/");
    // Es una pregunta frecuente: se abre y muestra los dos caminos.
    const instalar = page.locator("#instalar");
    await instalar.locator("summary").click();
    await expect(instalar.locator("h3")).toHaveText(["iPhone · desde Safari", "Android · desde Chrome"]);
    await expect(instalar).toContainText("Agregar a inicio");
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

test("abierta desde el ícono instalado y sin sesión, muestra la landing con Ingresar y Crear cuenta", async ({ page }) => {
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
  await expect(page.locator("header").getByRole("link", { name: "Crear cuenta" })).toBeVisible();
});

test.describe("con reducir movimiento", () => {
  test.use({ reducedMotion: "reduce" });

  test("todo está a la vista desde el principio, sin nada fijado al scroll", async ({ page }) => {
    await sinSesion(page);
    await page.goto("/");
    // La comanda ya impresa y el mapa en su final ("va en camino").
    await expect(page.locator(".landing-maquina dd").first()).toHaveText("Mozo/a");
    // Elegir otro puesto la cambia sin moverse.
    await page.locator(".landing-maquina").getByRole("button", { name: "Barista" }).click();
    await expect(page.locator(".landing-maquina dd").first()).toHaveText("Barista");
    expect(await page.locator(".landing-comanda").evaluate((el) => el.getAnimations().length)).toBe(0);
    const ficha = page.locator(".landing-mapa-pie");
    await expect(ficha).toContainText("Lucía, moza");
    await expect(ficha).toContainText("Va en camino a Tu bar");
    // Sin reloj ni minutos: en la landing se leen como una promesa.
    await expect(page.locator(".landing-mapa")).not.toContainText(/\d min|\d{2}:\d{2}/);
    // La comanda tampoco lleva hora (antes «Comanda · Tu bar · 20:46»).
    await expect(page.locator(".landing-comanda-tope")).toHaveText("Comanda · Tu bar");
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
