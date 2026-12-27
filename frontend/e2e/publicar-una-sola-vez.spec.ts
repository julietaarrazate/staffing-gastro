import { test, expect, type Page, type Route } from "@playwright/test";
import { deContrato, fulfillContrato } from "./contrato";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash, enDias } from "./mocks";

/**
 * Un intento del asistente de publicar crea UN solo turno (2026-11-12).
 *
 * Publicar son dos pedidos: crear el borrador (`POST /shifts`) y publicarlo
 * (`POST /shifts/{id}/publish`). Antes el asistente se olvidaba del borrador
 * apenas lo creaba: si publicar fallaba —o se perdía la respuesta con mala
 * señal— el siguiente toque en «Publicar turno» creaba OTRO borrador y lo
 * publicaba. Quedaban dos turnos iguales publicados, o uno publicado y un
 * borrador suelto en el panel.
 *
 * Acá no alcanza con mirar la pantalla (en los dos casos termina diciendo
 * «¡Turno publicado!»): lo que se mide es qué le quedó al servidor. Por eso
 * la API simulada guarda los turnos y se comporta como el backend real ante
 * una `Idempotency-Key` repetida (`backend/app/core/idempotency.py`):
 * mismo pedido → devuelve la respuesta guardada sin ejecutar de nuevo;
 * misma clave con otro cuerpo → 422; un pedido que falló no guarda nada.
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

/** Cómo falla un pedido: no llega al servidor, llega y se pierde la
 * respuesta, o el servidor lo rechaza con ese código HTTP sin ejecutarlo. */
type Falla = "no-llega" | "respuesta-perdida" | number;

type Pedido = { metodo: string; ruta: string; clave: string | null; cuerpo: string };
type Turno = { estado: "borrador" | "publicado" | "cancelado"; datos: Record<string, unknown> };
type Resultado = { status: number; respuesta: unknown };

async function servidorDeTurnos(
  page: Page,
  fallas: { crear?: Falla[]; editar?: Falla[]; publicar?: Falla[] } = {}
) {
  const pedidos: Pedido[] = [];
  const turnos = new Map<string, Turno>();
  const guardadas = new Map<string, { huella: string; resultado: Resultado }>();
  const fallasCrear = [...(fallas.crear ?? [])];
  const fallasEditar = [...(fallas.editar ?? [])];
  const fallasPublicar = [...(fallas.publicar ?? [])];
  /** Mientras exista, leer un turno espera a que se suelte (servidor lento). */
  let compuertaDeLecturas: Promise<void> | null = null;

  const responder = (route: Route, { status, respuesta }: Resultado) =>
    route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(respuesta),
    });

  function anotar(route: Route): Pedido {
    const req = route.request();
    const pedido = {
      metodo: req.method(),
      ruta: new URL(req.url()).pathname.replace("/api/v1", ""),
      clave: req.headers()["idempotency-key"] ?? null,
      cuerpo: req.postData() ?? "",
    };
    pedidos.push(pedido);
    return pedido;
  }

  /** Un pedido protegido por `Idempotency-Key`, con la falla que le toque. */
  async function atender(route: Route, falla: Falla | undefined, ejecutar: () => Resultado) {
    const { metodo, ruta, clave, cuerpo } = anotar(route);
    if (falla === "no-llega") return route.abort("failed");
    if (typeof falla === "number") {
      return responder(route, { status: falla, respuesta: { detail: `Rechazado (${falla})` } });
    }
    const huella = `${metodo} ${ruta} ${cuerpo}`;
    const previa = clave ? guardadas.get(clave) : undefined;
    if (previa && previa.huella !== huella) {
      return responder(route, {
        status: 422,
        respuesta: { detail: "Esta Idempotency-Key ya se usó con un pedido distinto" },
      });
    }
    const resultado = previa?.resultado ?? ejecutar();
    if (clave && !previa && resultado.status < 400) guardadas.set(clave, { huella, resultado });
    if (falla === "respuesta-perdida") return route.abort("failed");
    return responder(route, resultado);
  }

  // Lo que no es de este flujo (perfil del local, avisos, sesión) no sale a
  // la red. Los handlers de abajo se registran después y ganan.
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: route.request().method() === "GET" ? "[]" : "{}",
    })
  );
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) =>
    responder(route, { status: 200, respuesta: EMPLOYER })
  );

  await page.route("**/api/v1/shifts", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    return atender(route, fallasCrear.shift(), () => {
      const id = `turno-${turnos.size + 1}`;
      turnos.set(id, { estado: "borrador", datos: route.request().postDataJSON() });
      return { status: 201, respuesta: { id, status: "borrador" } };
    });
  });

  function leer(route: Route) {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    const turno = turnos.get(id);
    if (!turno) return responder(route, { status: 404, respuesta: { detail: "Turno no encontrado" } });
    return responder(route, { status: 200, respuesta: { ...turno.datos, id, status: turno.estado } });
  }

  await page.route(/\/api\/v1\/shifts\/turno-\d+$/, (route) => {
    // Leer un turno: cómo está hoy en el servidor. No entra al recorrido, que
    // cuenta lo que cambia algo.
    if (route.request().method() === "GET") {
      return (async () => {
        if (compuertaDeLecturas) await compuertaDeLecturas;
        return leer(route);
      })();
    }
    if (route.request().method() !== "PUT") return route.fallback();
    const { ruta } = anotar(route);
    const falla = fallasEditar.shift();
    if (falla === "no-llega") return route.abort("failed");
    const id = ruta.split("/")[2];
    const turno = turnos.get(id);
    if (!turno) return responder(route, { status: 404, respuesta: { detail: "Turno no encontrado" } });
    turno.datos = route.request().postDataJSON();
    if (falla === "respuesta-perdida") return route.abort("failed");
    return responder(route, { status: 200, respuesta: { id, status: turno.estado } });
  });

  await page.route(/\/api\/v1\/shifts\/turno-\d+\/publish$/, (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2)!;
    return atender(route, fallasPublicar.shift(), () => {
      const turno = turnos.get(id);
      if (!turno) return { status: 404, respuesta: { detail: "Turno no encontrado" } };
      if (turno.estado !== "borrador") {
        return { status: 400, respuesta: { detail: "El turno ya no está en borrador" } };
      }
      turno.estado = "publicado";
      return { status: 200, respuesta: { id, status: "publicado" } };
    });
  });

  return {
    turnos,
    /** Las lecturas de un turno quedan esperando hasta llamar a lo que devuelve. */
    demorarLecturas: () => {
      let soltar: () => void = () => {};
      compuertaDeLecturas = new Promise<void>((r) => (soltar = r));
      return () => {
        compuertaDeLecturas = null;
        soltar();
      };
    },
    /** Los pedidos de este flujo, en orden: `"POST /shifts"`, etc. */
    recorrido: () => pedidos.map((p) => `${p.metodo} ${p.ruta}`),
    de: (metodo: string, ruta: string) =>
      pedidos.filter((p) => p.metodo === metodo && p.ruta === ruta),
  };
}

const botonPublicar = (page: Page) => page.getByRole("button", { name: "Publicar turno" });

/** Completa el asistente hasta el último paso, con $15.000 de pago. */
async function llegarAPublicar(page: Page) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.goto("/shifts/new");

  await page.getByRole("button", { name: "Mozo/a" }).click();
  await page.locator('input[type="datetime-local"]').first().fill(enDias(30, "20:00"));
  await page.locator('input[type="datetime-local"]').nth(1).fill(enDias(30, "23:00"));
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByPlaceholder("48.000").fill("15000");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.locator("select").nth(1).selectOption("Palermo");
  await expect(botonPublicar(page)).toBeEnabled();
}

/** Un intento que termina en error: aviso a la vista y botón otra vez libre. */
async function intentarYFallar(page: Page, aviso: string | RegExp = "No se pudo publicar") {
  await botonPublicar(page).click();
  await expect(page.getByText(aviso).first()).toBeVisible();
  await expect(botonPublicar(page)).toBeEnabled();
}

async function cambiarElPago(page: Page, monto: string) {
  await page.getByRole("button", { name: "Atrás" }).click();
  await page.getByPlaceholder("48.000").fill(monto);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(botonPublicar(page)).toBeEnabled();
}

const FALLAS_AL_PUBLICAR: { caso: string; falla: Falla }[] = [
  // El caso de la mala señal: el servidor publicó, la respuesta no volvió.
  { caso: "se pierde la respuesta de publicar", falla: "respuesta-perdida" },
  { caso: "el pedido de publicar no llega", falla: "no-llega" },
  { caso: "el servidor falla al publicar", falla: 500 },
];

for (const { caso, falla } of FALLAS_AL_PUBLICAR) {
  test(`${caso}: reintentar publica el mismo turno, no crea otro`, async ({ page }) => {
    const servidor = await servidorDeTurnos(page, { publicar: [falla] });
    await llegarAPublicar(page);

    await intentarYFallar(page, falla === 500 ? "Rechazado (500)" : "No se pudo publicar");
    await botonPublicar(page).click();
    await expect(page.getByText("¡Turno publicado!")).toBeVisible();

    if (falla === "respuesta-perdida") {
      // El primero había llegado: antes de reintentar se mira el turno, se ve
      // que ya está publicado tal cual y no se manda nada más (2026-12-26).
      expect(servidor.recorrido()).toEqual(["POST /shifts", "POST /shifts/turno-1/publish"]);
    } else {
      // Un solo borrador, y el segundo publicar va al mismo turno con la
      // misma clave.
      expect(servidor.recorrido()).toEqual([
        "POST /shifts",
        "POST /shifts/turno-1/publish",
        "POST /shifts/turno-1/publish",
      ]);
      const [primero, segundo] = servidor.de("POST", "/shifts/turno-1/publish");
      expect(primero.clave).toBeTruthy();
      expect(segundo.clave).toBe(primero.clave);
    }
    expect([...servidor.turnos.values()].map((t) => t.estado)).toEqual(["publicado"]);
  });
}

test("se pierde la respuesta de crear: el reintento repite el mismo pedido con la misma clave", async ({
  page,
}) => {
  const servidor = await servidorDeTurnos(page, { crear: ["respuesta-perdida"] });
  await llegarAPublicar(page);

  await intentarYFallar(page);
  await botonPublicar(page).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();

  expect(servidor.recorrido()).toEqual([
    "POST /shifts",
    "POST /shifts",
    "POST /shifts/turno-1/publish",
  ]);
  const [primero, segundo] = servidor.de("POST", "/shifts");
  expect(primero.clave).toBeTruthy();
  expect(segundo.clave).toBe(primero.clave);
  expect(segundo.cuerpo).toBe(primero.cuerpo);
  expect([...servidor.turnos.values()].map((t) => t.estado)).toEqual(["publicado"]);
});

test("si cambia el formulario después del primer intento, se actualiza el borrador antes de publicar", async ({
  page,
}) => {
  const servidor = await servidorDeTurnos(page, { publicar: ["no-llega"] });
  await llegarAPublicar(page);

  await intentarYFallar(page);
  await cambiarElPago(page, "18000");
  await botonPublicar(page).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();

  expect(servidor.recorrido()).toEqual([
    "POST /shifts",
    "POST /shifts/turno-1/publish",
    "PUT /shifts/turno-1",
    "POST /shifts/turno-1/publish",
  ]);
  // Lo que queda publicado es lo último que la persona vio en el resumen.
  const turnos = [...servidor.turnos.values()];
  expect(turnos).toHaveLength(1);
  expect(turnos[0].estado).toBe("publicado");
  expect(turnos[0].datos.pay_amount).toBe("18000");
});

test("si se pierde la respuesta de una edición, el borrador se vuelve a guardar antes de publicar", async ({
  page,
}) => {
  const servidor = await servidorDeTurnos(page, {
    publicar: ["no-llega"],
    editar: ["respuesta-perdida"],
  });
  await llegarAPublicar(page);

  await intentarYFallar(page);
  // Sube el pago: el servidor lo guarda, pero la respuesta no vuelve.
  await cambiarElPago(page, "18000");
  await intentarYFallar(page);
  // Se arrepiente y vuelve al pago original. El asistente no sabe qué quedó
  // guardado, así que no puede dar por bueno lo que mandó al crear.
  await cambiarElPago(page, "15000");
  await botonPublicar(page).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();

  expect(servidor.recorrido()).toEqual([
    "POST /shifts",
    "POST /shifts/turno-1/publish",
    "PUT /shifts/turno-1",
    "PUT /shifts/turno-1",
    "POST /shifts/turno-1/publish",
  ]);
  const turnos = [...servidor.turnos.values()];
  expect(turnos).toHaveLength(1);
  expect(turnos[0].estado).toBe("publicado");
  expect(turnos[0].datos.pay_amount).toBe("15000");
});

test("respuesta de crear perdida y formulario cambiado: recupera el borrador y lo actualiza", async ({
  page,
}) => {
  const servidor = await servidorDeTurnos(page, { crear: ["respuesta-perdida"] });
  await llegarAPublicar(page);

  await intentarYFallar(page);
  await cambiarElPago(page, "18000");
  await botonPublicar(page).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();

  // No se sabe si el borrador se creó: se repite el pedido ORIGINAL (misma
  // clave, mismo cuerpo) para que el servidor devuelva el que ya tiene, y el
  // cambio va después como edición. Con la misma clave y el cuerpo nuevo el
  // servidor responde 422 y el asistente queda trabado.
  expect(servidor.recorrido()).toEqual([
    "POST /shifts",
    "POST /shifts",
    "PUT /shifts/turno-1",
    "POST /shifts/turno-1/publish",
  ]);
  const [primero, segundo] = servidor.de("POST", "/shifts");
  expect(segundo.clave).toBe(primero.clave);
  expect(segundo.cuerpo).toBe(primero.cuerpo);
  const turnos = [...servidor.turnos.values()];
  expect(turnos).toHaveLength(1);
  expect(turnos[0].estado).toBe("publicado");
  expect(turnos[0].datos.pay_amount).toBe("18000");
});

test("si el servidor rechaza los datos al crear, el reintento manda el formulario corregido", async ({
  page,
}) => {
  const servidor = await servidorDeTurnos(page, { crear: [400] });
  await llegarAPublicar(page);

  await intentarYFallar(page, "Rechazado (400)");
  await cambiarElPago(page, "18000");
  await botonPublicar(page).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();

  // El rechazo fue una respuesta del servidor: no creó nada, así que no hay
  // borrador que recuperar y el pedido nuevo lleva los datos nuevos.
  expect(servidor.recorrido()).toEqual([
    "POST /shifts",
    "POST /shifts",
    "POST /shifts/turno-1/publish",
  ]);
  const turnos = [...servidor.turnos.values()];
  expect(turnos).toHaveLength(1);
  expect(turnos[0].estado).toBe("publicado");
  expect(turnos[0].datos.pay_amount).toBe("18000");
});

test("con el tope del plan el borrador queda guardado y el asistente lleva al panel", async ({
  page,
}) => {
  const servidor = await servidorDeTurnos(page, { publicar: [402] });
  await llegarAPublicar(page);

  await botonPublicar(page).click();
  await expect(page.getByText("Llegaste al límite de tu plan")).toBeVisible();
  await page.getByRole("button", { name: "Ahora no" }).click();
  await expect(page).toHaveURL("/shifts");

  expect(servidor.recorrido()).toEqual(["POST /shifts", "POST /shifts/turno-1/publish"]);
  expect([...servidor.turnos.values()].map((t) => t.estado)).toEqual(["borrador"]);
});


/**
 * El borrador que se publicó por otro lado (2026-12-26). Con el tope del plan
 * el asistente deja el turno como borrador y manda al Panel, que es donde se
 * publica después. El borrador de la pestaña seguía atado a ese turno: volver
 * a «Publicar turno» lo retomaba y, al cargar otro, le guardaba encima los
 * datos nuevos (el servidor lo permite: es editar un turno publicado) y no
 * creaba ninguno. A quien ya se había postulado le cambiaba el turno.
 */
const CLAVE_BORRADOR = "staffya:borrador:publicar-turno";
const borradorDeLaPestana = (page: Page) =>
  page.evaluate((clave) => {
    const crudo = sessionStorage.getItem(clave);
    return crudo ? (JSON.parse(crudo) as { position: string | null; servidor: { id: string } | null }) : null;
  }, CLAVE_BORRADOR);

/** Carga otro turno desde el primer paso: $22.000 y otro día. */
async function cargarOtroTurno(page: Page) {
  await page.getByRole("button", { name: "Mozo/a" }).click();
  await page.locator('input[type="datetime-local"]').first().fill(enDias(31, "20:00"));
  await page.locator('input[type="datetime-local"]').nth(1).fill(enDias(31, "23:00"));
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByPlaceholder("48.000").fill("22000");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.locator("select").nth(1).selectOption("Palermo");
  await expect(botonPublicar(page)).toBeEnabled();
}

test("un borrador que ya se publicó desde el Panel no se retoma: el turno nuevo no pisa el publicado", async ({
  page,
}) => {
  const servidor = await servidorDeTurnos(page, { publicar: [402] });
  await llegarAPublicar(page);
  await botonPublicar(page).click();
  await expect(page.getByText("Llegaste al límite de tu plan")).toBeVisible();
  await page.getByRole("button", { name: "Ahora no" }).click();
  await expect(page).toHaveURL("/shifts");
  expect((await borradorDeLaPestana(page))?.servidor?.id).toBe("turno-1");

  // Se publica por otro lado (otra pestaña, otro dispositivo).
  servidor.turnos.get("turno-1")!.estado = "publicado";

  await page.goto("/shifts/new");
  await expect(page.getByText("El turno que habías empezado ya está publicado. Lo ves en tu Panel.")).toBeVisible();
  // El asistente arranca de cero, sin atar a ese turno.
  await expect.poll(async () => (await borradorDeLaPestana(page))?.servidor ?? null).toBeNull();
  await expect.poll(async () => (await borradorDeLaPestana(page))?.position ?? null).toBeNull();

  await cargarOtroTurno(page);
  await botonPublicar(page).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();

  // Dos turnos: el publicado quedó como estaba y el nuevo es otro.
  expect(servidor.recorrido()).toEqual([
    "POST /shifts",
    "POST /shifts/turno-1/publish",
    "POST /shifts",
    "POST /shifts/turno-2/publish",
  ]);
  const [primero, segundo] = servidor.de("POST", "/shifts");
  expect(segundo.clave).not.toBe(primero.clave);
  expect(servidor.turnos.get("turno-1")).toMatchObject({ estado: "publicado", datos: { pay_amount: "15000" } });
  expect(servidor.turnos.get("turno-2")).toMatchObject({ estado: "publicado", datos: { pay_amount: "22000" } });
});

test("con el asistente abierto, un turno que ya se publicó no se cambia: avisa, y el próximo toque crea otro", async ({
  page,
}) => {
  const servidor = await servidorDeTurnos(page, { publicar: ["no-llega"] });
  await llegarAPublicar(page);
  await intentarYFallar(page);

  servidor.turnos.get("turno-1")!.estado = "publicado";
  await cambiarElPago(page, "22000");
  await botonPublicar(page).click();
  await expect(page.getByText(/Ese turno ya está publicado: no lo cambiamos\./)).toBeVisible();
  await expect(botonPublicar(page)).toBeEnabled();
  // Ni se editó ni se creó nada todavía.
  expect(servidor.recorrido()).toEqual(["POST /shifts", "POST /shifts/turno-1/publish"]);
  expect(servidor.turnos.get("turno-1")!.datos.pay_amount).toBe("15000");

  await botonPublicar(page).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();
  expect(servidor.recorrido()).toEqual([
    "POST /shifts",
    "POST /shifts/turno-1/publish",
    "POST /shifts",
    "POST /shifts/turno-2/publish",
  ]);
  // Con la clave de antes el servidor devolvería el turno viejo.
  const [primero, segundo] = servidor.de("POST", "/shifts");
  expect(segundo.clave).not.toBe(primero.clave);
  expect(servidor.turnos.get("turno-1")).toMatchObject({ estado: "publicado", datos: { pay_amount: "15000" } });
  expect(servidor.turnos.get("turno-2")).toMatchObject({ estado: "publicado", datos: { pay_amount: "22000" } });
});

test("si el turno del resumen ya está publicado, lo confirma sin mandar nada más", async ({ page }) => {
  const servidor = await servidorDeTurnos(page, { publicar: [500] });
  await llegarAPublicar(page);
  await intentarYFallar(page, "Rechazado (500)");

  // Se publicó desde el Panel en otra pestaña.
  servidor.turnos.get("turno-1")!.estado = "publicado";
  await botonPublicar(page).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();

  // Antes pedía publicar de nuevo, el servidor contestaba «ya no está en
  // borrador» y el asistente quedaba trabado en ese aviso.
  expect(servidor.recorrido()).toEqual(["POST /shifts", "POST /shifts/turno-1/publish"]);
  expect(await borradorDeLaPestana(page)).toBeNull();
});

test("un borrador retomado que se canceló también se suelta", async ({ page }) => {
  const servidor = await servidorDeTurnos(page, { publicar: [402] });
  await llegarAPublicar(page);
  await botonPublicar(page).click();
  await page.getByRole("button", { name: "Ahora no" }).click();
  await expect(page).toHaveURL("/shifts");

  servidor.turnos.get("turno-1")!.estado = "cancelado";
  await page.goto("/shifts/new");
  await expect(page.getByText("El turno que habías empezado ya se cerró. Podés cargar uno nuevo.")).toBeVisible();
  await expect.poll(async () => (await borradorDeLaPestana(page))?.servidor ?? null).toBeNull();
});

test("si el servidor tarda en contestar y ya se está cargando otro turno encima, lo escrito no se borra", async ({
  page,
}) => {
  const servidor = await servidorDeTurnos(page, { publicar: [402] });
  await llegarAPublicar(page);
  await botonPublicar(page).click();
  await page.getByRole("button", { name: "Ahora no" }).click();
  await expect(page).toHaveURL("/shifts");
  servidor.turnos.get("turno-1")!.estado = "publicado";

  const soltar = servidor.demorarLecturas();
  await page.goto("/shifts/new?paso=3");
  await expect(botonPublicar(page)).toBeEnabled();
  await cambiarElPago(page, "22000");
  soltar();
  await expect(page.getByText("El turno que habías empezado ya está publicado. Lo ves en tu Panel.")).toBeVisible();
  // Lo que cargó sigue ahí, ya sin atar al turno publicado.
  await expect.poll(async () => (await borradorDeLaPestana(page))?.servidor ?? null).toBeNull();
  expect((await borradorDeLaPestana(page))?.position).toBe("mozo");
  await expect(botonPublicar(page)).toBeEnabled();
  await botonPublicar(page).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();

  expect(servidor.recorrido()).toEqual([
    "POST /shifts",
    "POST /shifts/turno-1/publish",
    "POST /shifts",
    "POST /shifts/turno-2/publish",
  ]);
  expect(servidor.turnos.get("turno-1")).toMatchObject({ estado: "publicado", datos: { pay_amount: "15000" } });
  expect(servidor.turnos.get("turno-2")).toMatchObject({ estado: "publicado", datos: { pay_amount: "22000" } });
});

test("si la persona se fue de la pantalla antes de que el servidor conteste, no se toca nada", async ({ page }) => {
  const servidor = await servidorDeTurnos(page, { publicar: [402] });
  await llegarAPublicar(page);
  await botonPublicar(page).click();
  await page.getByRole("button", { name: "Ahora no" }).click();
  await expect(page).toHaveURL("/shifts");
  servidor.turnos.get("turno-1")!.estado = "publicado";

  const soltar = servidor.demorarLecturas();
  const lectura = page.waitForResponse(/\/api\/v1\/shifts\/turno-1$/);
  await page.goto("/shifts/new");
  await page.getByRole("button", { name: "Cerrar" }).click();
  await expect(page).toHaveURL("/shifts");
  soltar();
  await lectura;
  // Un rato para que, si fuera a hacer algo, lo haga.
  await page.waitForTimeout(400);
  await expect(page.getByText(/El turno que habías empezado/)).toHaveCount(0);
  // El borrador sigue como estaba: la próxima vez que se abra se vuelve a mirar.
  expect((await borradorDeLaPestana(page))?.servidor?.id).toBe("turno-1");
});

test("un borrador retomado que sigue siendo borrador se publica como siempre", async ({ page }) => {
  const servidor = await servidorDeTurnos(page, { publicar: [402] });
  await llegarAPublicar(page);
  await botonPublicar(page).click();
  await page.getByRole("button", { name: "Ahora no" }).click();
  await expect(page).toHaveURL("/shifts");

  // Mejoró el plan y vuelve al asistente: el mismo turno, sin crear otro.
  await page.goto("/shifts/new?paso=3");
  await expect(botonPublicar(page)).toBeEnabled();
  await botonPublicar(page).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();
  expect(servidor.recorrido()).toEqual([
    "POST /shifts",
    "POST /shifts/turno-1/publish",
    "POST /shifts/turno-1/publish",
  ]);
  expect([...servidor.turnos.values()].map((t) => t.estado)).toEqual(["publicado"]);
});

test("publicar el borrador desde el Panel suelta el que esta pestaña tenía guardado", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2037-12-16T12:00:00-03:00")); // el Panel filtra por semana
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) => fulfillContrato(route, "auth_me_employer"));
  let publicado = false;
  const delPanel = () =>
    deContrato("turnos_del_comercio", [{ id: "turno-1", status: publicado ? "publicado" : "borrador" }]);
  await page.route("**/api/v1/shifts/me", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(delPanel()) })
  );
  await page.route("**/api/v1/shifts/turno-1/publish", (route) => {
    publicado = true;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(deContrato("turno_publicar", { id: "turno-1" })),
    });
  });
  await page.goto("/shifts");
  // Lo que deja «Publicar turno» cuando el plan no alcanza y manda al Panel.
  await page.evaluate((clave) => {
    sessionStorage.setItem(clave, JSON.stringify({ owner: "user-1", servidor: { id: "turno-1", saved: "{}" } }));
  }, CLAVE_BORRADOR);

  await page
    .locator(".no-select", { has: page.getByText("Borrador", { exact: true }) })
    .getByRole("button", { name: "Publicar turno" })
    .click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();
  expect(await borradorDeLaPestana(page)).toBeNull();
});

// La key de publicar dura 23 horas, no 5 minutos: el servidor la recuerda 24.
const diezMinutosDespues = (page: Page) => page.clock.setFixedTime(new Date(Date.now() + 10 * 60_000));

test("a los 10 minutos de perder la respuesta de crear, sale la misma clave y queda un solo turno", async ({
  page,
}) => {
  const servidor = await servidorDeTurnos(page, { crear: ["respuesta-perdida"] });
  await llegarAPublicar(page);
  await intentarYFallar(page);
  await diezMinutosDespues(page);
  await cambiarElPago(page, "17000");
  await botonPublicar(page).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();

  // El crear repite su cuerpo (por eso la misma clave) y el pago nuevo va aparte.
  const [primero, segundo] = servidor.de("POST", "/shifts");
  expect(segundo.clave).toBe(primero.clave);
  expect(segundo.cuerpo).toBe(primero.cuerpo);
  expect(servidor.turnos.size).toBe(1);
  expect(servidor.recorrido()).toEqual([
    "POST /shifts",
    "POST /shifts",
    "PUT /shifts/turno-1",
    "POST /shifts/turno-1/publish",
  ]);
});

test("un 429 es un «no»: lo corregido sale directo, con otra clave", async ({ page }) => {
  const servidor = await servidorDeTurnos(page, { crear: [429] });
  await llegarAPublicar(page);
  await intentarYFallar(page, "Rechazado (429)");
  await cambiarElPago(page, "17000");
  await botonPublicar(page).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();

  const [primero, segundo] = servidor.de("POST", "/shifts");
  expect(segundo.cuerpo).toContain("17000");
  expect(segundo.clave).not.toBe(primero.clave);
  expect(servidor.recorrido()).toEqual(["POST /shifts", "POST /shifts", "POST /shifts/turno-1/publish"]);
});

// Un deploy a mitad del pedido deja la key reservada y sin respuesta: el
// servidor contesta «en curso» a esa key hasta que la limpia, 24 h después.
const EN_CURSO = "Esta operación ya está en curso, reintentá en unos segundos";
const seisMinutosDespues = (page: Page) => page.clock.setFixedTime(new Date(Date.now() + 6 * 60_000));

/** La primera key que llegue a `ruta` queda colgada; con otra, el pedido sigue. */
async function colgarLaPrimeraClave(page: Page, ruta: string | RegExp) {
  const claves: string[] = [];
  const cuerpos: string[] = [];
  await page.route(ruta, (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    claves.push(route.request().headers()["idempotency-key"]);
    cuerpos.push(route.request().postData() ?? "");
    if (claves.at(-1) !== claves[0]) return route.fallback();
    return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ detail: EN_CURSO }) });
  });
  return { claves, cuerpos };
}

test("crear contesta siempre «en curso»: a los 6 minutos suelta la clave y publica lo que se ve", async ({ page }) => {
  await servidorDeTurnos(page);
  const { claves, cuerpos } = await colgarLaPrimeraClave(page, "**/api/v1/shifts");
  await llegarAPublicar(page);
  await intentarYFallar(page, EN_CURSO);
  await seisMinutosDespues(page);
  await cambiarElPago(page, "17000");
  await intentarYFallar(page, "No pudimos confirmar el intento anterior.");
  await botonPublicar(page).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();
  expect(claves).toHaveLength(3);
  expect(claves[2]).not.toBe(claves[0]);
  expect(cuerpos[2]).toContain("17000");
});

test("publicar el borrador contesta siempre «en curso»: a los 6 minutos se destraba", async ({ page }) => {
  await servidorDeTurnos(page);
  const { claves } = await colgarLaPrimeraClave(page, /\/api\/v1\/shifts\/turno-\d+\/publish$/);
  await llegarAPublicar(page);
  await intentarYFallar(page, EN_CURSO);
  await seisMinutosDespues(page);
  await intentarYFallar(page, "No pudimos confirmar el intento anterior. Tocá de nuevo para publicar.");
  await botonPublicar(page).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();
  expect(claves).toHaveLength(3);
  expect(claves[2]).not.toBe(claves[0]);
});

test("si al publicar contesta que ya está publicado, lo confirma en vez de mostrar un error", async ({ page }) => {
  const servidor = await servidorDeTurnos(page);
  // Terminó de publicarse entre la lectura y este pedido.
  await page.route(/\/api\/v1\/shifts\/turno-\d+\/publish$/, (route) => {
    servidor.turnos.get("turno-1")!.estado = "publicado";
    return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ detail: "Este turno ya está publicado." }) });
  });
  await llegarAPublicar(page);
  await botonPublicar(page).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();
});
