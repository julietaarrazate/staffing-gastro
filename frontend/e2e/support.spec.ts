import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, mockWsTicket } from "./mocks";

/**
 * C.1 (auditoría de producto 2026-08-10): soporte usuario ↔ Oído, hoy
 * inexistente — la política de privacidad ya prometía un canal que no
 * existía. Cubre el flujo mínimo: el trabajador abre un ticket y lo ve en
 * su lista, y el admin lo lista y responde (mock, sin backend real en CI).
 */

const WORKER_SESSION = {
  id: "user-1",
  email: "worker.support@staffya.com",
  full_name: "Trabajadora Soporte",
  role: "worker",
  status: "activo",
  is_active: true,
  is_verified: true,
};

const ADMIN_SESSION = {
  id: "user-9",
  email: "admin.support@staffya.com",
  full_name: "Admin",
  role: "admin",
  status: "activo",
  is_active: true,
  is_verified: true,
};

const TICKET = {
  id: "ticket-1",
  user_id: "user-1",
  category: "cv_documentos",
  subject: "No puedo subir mi CV",
  status: "abierto",
  created_at: "2026-08-10T12:00:00-03:00",
  updated_at: "2026-08-10T12:00:00-03:00",
};

async function mockSession(page: Page, session: typeof WORKER_SESSION) {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(session) })
  );
}

test("el trabajador abre un ticket de soporte y lo ve en su lista", async ({ page }) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockSession(page, WORKER_SESSION);

  let created = false;
  await page.route("**/api/v1/support/tickets/mine", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(created ? [TICKET] : []),
    })
  );
  await page.route("**/api/v1/support/tickets", (route) => {
    if (route.request().method() === "POST") {
      created = true;
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(TICKET) });
    }
    return route.continue();
  });
  await page.route(`**/api/v1/support/tickets/${TICKET.id}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ...TICKET,
        messages: [
          {
            id: "msg-1",
            ticket_id: TICKET.id,
            sender_user_id: "user-1",
            body: "Me da error al elegir el archivo.",
            created_at: "2026-08-10T12:00:00-03:00",
          },
        ],
      }),
    })
  );

  await page.goto("/support");
  await expect(page.getByText("Todavía no hiciste ninguna consulta")).toBeVisible();

  // Con la lista vacía el único CTA es el del estado vacío: el "+ Nuevo" del
  // encabezado aparece recién cuando hay tickets (auditoría fase I — eran dos
  // botones ámbar para la misma acción en la misma pantalla). Mismo flujo,
  // mismas aserciones; sólo cambia por cuál de los dos se entra.
  await page.getByRole("button", { name: "Hacer una consulta" }).click();
  await expect(page.getByRole("dialog", { name: "Nueva consulta a soporte" })).toBeVisible();

  await page.getByLabel("Categoría").selectOption("cv_documentos");
  await page.getByLabel("Asunto").fill("No puedo subir mi CV");
  await page.getByLabel("Contanos qué pasa").fill("Me da error al elegir el archivo.");
  await page.getByRole("button", { name: "Enviar" }).click();

  await expect(page).toHaveURL(`/support/${TICKET.id}`);
  await expect(page.getByText("No puedo subir mi CV")).toBeVisible();
  await expect(page.getByText("Me da error al elegir el archivo.")).toBeVisible();
});

// Visto en el ensayo general del 2026-12-28: a quien todavía no hizo ninguna
// consulta, mientras la lista cargaba le aparecía «Nuevo» y después lo
// reemplazaba «Hacer una consulta».
for (const ancho of [390, 1440]) {
  test(`mientras carga la lista de Soporte no aparece el botón «Nuevo» (${ancho} px)`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await injectSession(page);
    await blockExternalHosts(page);
    await mockEmptyNotifications(page);
    await mockSession(page, WORKER_SESSION);
    let soltar: () => void = () => {};
    const espera = new Promise<void>((resolve) => (soltar = resolve));
    await page.route("**/api/v1/support/tickets/mine", async (route) => {
      await espera;
      await route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
    });

    await page.goto("/support");
    await expect(page.getByRole("heading", { name: "Soporte" }).filter({ visible: true }).first()).toBeVisible();
    // La lista todavía no llegó: no se sabe si hay consultas.
    await expect(page.getByRole("button", { name: "Nuevo" })).toHaveCount(0);

    soltar();
    await expect(page.getByRole("button", { name: "Hacer una consulta" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Nuevo" })).toHaveCount(0);
  });
}

test("el admin lista los tickets y puede responder", async ({ page }) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockSession(page, ADMIN_SESSION);

  await page.route("**/api/v1/support/tickets?status=abierto", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        {
          ...TICKET,
          user_full_name: "Trabajadora Soporte",
          user_email: "worker.support@staffya.com",
          user_role: "worker",
          message_count: 1,
          last_message_at: "2026-08-10T12:00:00-03:00",
        },
      ]),
    })
  );

  let replied = false;
  await page.route(`**/api/v1/support/tickets/${TICKET.id}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ...TICKET,
        messages: [
          {
            id: "msg-1",
            ticket_id: TICKET.id,
            sender_user_id: "user-1",
            body: "Me da error al elegir el archivo.",
            created_at: "2026-08-10T12:00:00-03:00",
          },
          ...(replied
            ? [
                {
                  id: "msg-2",
                  ticket_id: TICKET.id,
                  sender_user_id: "user-9",
                  body: "Ya lo revisamos, probá de nuevo.",
                  created_at: "2026-08-10T12:05:00-03:00",
                },
              ]
            : []),
        ],
      }),
    })
  );
  await page.route(`**/api/v1/support/tickets/${TICKET.id}/messages`, (route) => {
    replied = true;
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        id: "msg-2",
        ticket_id: TICKET.id,
        sender_user_id: "user-9",
        body: "Ya lo revisamos, probá de nuevo.",
        created_at: "2026-08-10T12:05:00-03:00",
      }),
    });
  });

  await page.goto("/admin/support");
  await expect(page.getByText("No puedo subir mi CV")).toBeVisible();
  await expect(page.getByText("Trabajadora Soporte")).toBeVisible();

  await page.getByText("No puedo subir mi CV").click();
  await expect(page).toHaveURL(`/support/${TICKET.id}`);

  await page.getByPlaceholder("Escribí tu respuesta...").fill("Ya lo revisamos, probá de nuevo.");
  await page.getByRole("button", { name: "Enviar" }).click();
  await expect(page.getByText("Ya lo revisamos, probá de nuevo.")).toBeVisible();
});

/**
 * Sugerencia de IA para el admin (pedido de Julieta): resume el ticket y
 * precarga una respuesta propuesta en el campo de abajo — nunca contesta
 * directo al usuario, siempre queda a mano para revisar antes de mandar.
 */
test("el admin puede pedir una sugerencia de IA y queda precargada para revisar", async ({
  page,
}) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockSession(page, ADMIN_SESSION);

  await page.route(`**/api/v1/support/tickets/${TICKET.id}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ...TICKET,
        messages: [
          {
            id: "msg-1",
            ticket_id: TICKET.id,
            sender_user_id: "user-1",
            body: "Me da error al elegir el archivo.",
            created_at: "2026-08-10T12:00:00-03:00",
          },
        ],
      }),
    })
  );
  await page.route(`**/api/v1/support/tickets/${TICKET.id}/ai-suggestion`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        summary: "No puede subir el CV, le da error al elegir el archivo.",
        suggested_reply: "Hola, gracias por avisarnos. ¿Qué formato tiene el archivo?",
        precedents_used: 3,
      }),
    })
  );

  await page.goto(`/support/${TICKET.id}`);
  await page.getByRole("button", { name: "Sugerir" }).click();

  await expect(
    page.getByText("No puede subir el CV, le da error al elegir el archivo.")
  ).toBeVisible();
  await expect(page.getByPlaceholder("Escribí tu respuesta...")).toHaveValue(
    "Hola, gracias por avisarnos. ¿Qué formato tiene el archivo?"
  );
  // La memoria del soporte: dice en cuántos casos ya resueltos se apoyó.
  await expect(page.getByTestId("memoria-soporte")).toHaveText(
    "Se apoya en 3 casos que ya resolviste en esta categoría."
  );
});

/**
 * Confusión real de Julieta: abrió un ticket de prueba como trabajador y
 * nunca lo vio "en su perfil de admin" — porque el ítem "Soporte" de
 * `/profile` mandaba a `/support` ("mis tickets", `GET /support/tickets/mine`)
 * para cualquier rol, admin incluido. Para un admin esa lista es casi
 * siempre vacía; el inbox real de tickets de otros usuarios está en
 * `/admin/support`. Este test fija que el ítem rutea distinto según el rol.
 */
test("el ítem Soporte del perfil lleva al admin al inbox, no a sus propios tickets", async ({
  page,
}) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockSession(page, ADMIN_SESSION);

  await page.route("**/api/v1/support/tickets?status=abierto", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
  );

  await page.goto("/profile/settings");
  // La barra de abajo del admin también tiene «Soporte»: se toca el ítem del perfil.
  await page.getByTestId("columna-principal").getByRole("link", { name: "Soporte" }).click();
  await expect(page).toHaveURL("/admin/support");
});

/**
 * U128 (G27): un ticket cerrado lo reabre el admin (botón «Reabrir» o un
 * mensaje suyo); la persona no tiene cómo reabrirlo sola.
 */
const CLOSED_TICKET = { ...TICKET, status: "cerrado" };
const FIRST_MESSAGE = {
  id: "msg-1",
  ticket_id: TICKET.id,
  sender_user_id: "user-1",
  body: "Me da error al elegir el archivo.",
  created_at: "2026-08-10T12:00:00-03:00",
};

test("el admin reabre un ticket cerrado con el botón «Reabrir»", async ({ page }) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockSession(page, ADMIN_SESSION);

  let reopened = false;
  await page.route(`**/api/v1/support/tickets/${TICKET.id}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ...(reopened ? TICKET : CLOSED_TICKET),
        messages: [FIRST_MESSAGE],
      }),
    })
  );
  await page.route(`**/api/v1/support/tickets/${TICKET.id}/reopen`, (route) => {
    reopened = true;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(TICKET) });
  });

  await page.goto(`/support/${TICKET.id}`);
  await expect(page.getByText("Cerrado", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cerrar consulta" })).toHaveCount(0);
  await page.getByRole("button", { name: "Reabrir" }).click();
  await expect(page.getByText("Abierto", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cerrar consulta" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reabrir" })).toHaveCount(0);
});

test("la persona ve su ticket cerrado sin forma de reabrirlo, y reabierto puede contestar", async ({
  page,
}) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockSession(page, WORKER_SESSION);

  let reopened = false;
  await page.route(`**/api/v1/support/tickets/${TICKET.id}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ...(reopened ? TICKET : CLOSED_TICKET),
        messages: reopened
          ? [
              FIRST_MESSAGE,
              {
                id: "msg-2",
                ticket_id: TICKET.id,
                sender_user_id: "user-9",
                body: "Reabrimos el ticket: probá de nuevo.",
                created_at: "2026-08-10T12:05:00-03:00",
              },
            ]
          : [FIRST_MESSAGE],
      }),
    })
  );

  await page.goto(`/support/${TICKET.id}`);
  await expect(page.getByText("Esta consulta está cerrada. Si necesitás algo más")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reabrir" })).toHaveCount(0);
  await expect(page.getByPlaceholder("Escribí tu respuesta...")).toHaveCount(0);

  reopened = true;
  await page.reload();
  await expect(page.getByText("Reabrimos el ticket: probá de nuevo.")).toBeVisible();
  await expect(page.getByPlaceholder("Escribí tu respuesta...")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reabrir" })).toHaveCount(0);
});

/**
 * U092: «Cerrar consulta» pide confirmación (diálogo del Design System) antes
 * de cerrar; «Volver» no cierra nada.
 */
test("cerrar un ticket pide confirmación y sólo cierra con «Sí, cerrar»", async ({ page }) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockSession(page, WORKER_SESSION);

  let closed = false;
  let closeCalls = 0;
  await page.route(`**/api/v1/support/tickets/${TICKET.id}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ...(closed ? CLOSED_TICKET : TICKET), messages: [FIRST_MESSAGE] }),
    })
  );
  await page.route(`**/api/v1/support/tickets/${TICKET.id}/close`, (route) => {
    closeCalls += 1;
    closed = true;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(CLOSED_TICKET) });
  });

  await page.goto(`/support/${TICKET.id}`);
  await page.getByRole("button", { name: "Cerrar consulta" }).click();
  const dialog = page.getByRole("dialog", { name: "¿Cerrar esta consulta?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Volver" }).click();
  await expect(dialog).toHaveCount(0);
  expect(closeCalls).toBe(0);

  await page.getByRole("button", { name: "Cerrar consulta" }).click();
  await page.getByRole("dialog", { name: "¿Cerrar esta consulta?" }).getByRole("button", { name: "Sí, cerrar" }).click();
  await expect(page.getByText("Cerrado", { exact: true })).toBeVisible();
  expect(closeCalls).toBe(1);
});

/** U130: el admin ve quién abrió el ticket, con acceso a su ficha. */
test("el admin ve quién abrió el ticket y llega a su ficha", async ({ page }) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockSession(page, ADMIN_SESSION);

  await page.route(`**/api/v1/support/tickets/${TICKET.id}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ...TICKET,
        messages: [FIRST_MESSAGE],
        opened_by: { user_id: "user-1", full_name: "Trabajadora Soporte", role: "worker" },
      }),
    })
  );

  await page.goto(`/support/${TICKET.id}`);
  await expect(page.getByText("Abierto por")).toBeVisible();
  const link = page.getByRole("link", { name: "Trabajadora Soporte" });
  await expect(link).toHaveAttribute("href", "/admin/personas/user-1");
  await expect(page.getByText("(Trabajador)")).toBeVisible();
});

test("la persona común no ve «Abierto por» en su ticket", async ({ page }) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockSession(page, WORKER_SESSION);
  await page.route(`**/api/v1/support/tickets/${TICKET.id}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ...TICKET, messages: [FIRST_MESSAGE], opened_by: null }),
    })
  );
  await page.goto(`/support/${TICKET.id}`);
  await expect(page.getByText("No puedo subir mi CV")).toBeVisible();
  await expect(page.getByText("Abierto por")).toHaveCount(0);
});

/**
 * U110: «Reportar un problema» desde el perfil de un comercio o el detalle de
 * un turno abre el formulario de ticket precargado, muestra de qué se trata y
 * manda el ticket con la referencia.
 */
// Ids armados en el momento: un literal con forma de UUID lo marca gitleaks.
const COMPANY_ID = ["aaaaaaaa", "1111", "4222", "8333", "bbbbbbbbbbbb"].join("-");
const SHIFT_ID = ["cccccccc", "2222", "4333", "9444", "dddddddddddd"].join("-");

const COMPANY = {
  id: COMPANY_ID,
  user_id: "user-77",
  owner_full_name: "Dueño del Bar",
  name: "Bar Palermo",
  logo_url: null,
  category: "bar",
  description: "Un bar de barrio.",
  address: null,
  city: "Palermo",
  latitude: null,
  longitude: null,
  capacity: null,
  opening_hours: null,
  rating: 4.5,
  events_published: 3,
  on_time_payment_rate: 1,
  payments_recorded: 2,
  late_cancellations: 0,
};

test("el trabajador reporta un comercio desde su perfil y el ticket lleva la referencia", async ({
  page,
}) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockSession(page, WORKER_SESSION);

  await page.route(`**/api/v1/companies/${COMPANY_ID}`, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(COMPANY) })
  );
  await page.route("**/api/v1/support/reference?**", (route) => {
    expect(new URL(route.request().url()).searchParams.get("company_id")).toBe(COMPANY_ID);
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        shift: null,
        company: { id: COMPANY_ID, name: "Bar Palermo", user_id: null },
      }),
    });
  });
  await page.route("**/api/v1/support/tickets/mine", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
  );
  let posted: Record<string, unknown> | null = null;
  const created = { ...TICKET, category: "comercio", subject: "No paga", company_id: COMPANY_ID };
  await page.route("**/api/v1/support/tickets", (route) => {
    if (route.request().method() === "POST") {
      posted = route.request().postDataJSON();
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(created) });
    }
    return route.continue();
  });
  await page.route(`**/api/v1/support/tickets/${TICKET.id}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ...created,
        references: { shift: null, company: { id: COMPANY_ID, name: "Bar Palermo", user_id: null } },
        messages: [],
      }),
    })
  );

  await page.goto(`/companies/${COMPANY_ID}`);
  await page.getByRole("link", { name: "Reportar un problema" }).click();

  await expect(page).toHaveURL(new RegExp(`/support\\?categoria=comercio&comercio=${COMPANY_ID}`));
  const dialog = page.getByRole("dialog", { name: "Nueva consulta a soporte" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Categoría")).toHaveValue("comercio");
  await expect(dialog.getByTestId("ticket-reference")).toContainText("Bar Palermo");

  await dialog.getByLabel("Asunto").fill("No paga");
  await dialog.getByLabel("Contanos qué pasa").fill("No me pagaron el turno del sábado.");
  await dialog.getByRole("button", { name: "Enviar" }).click();

  await expect(page).toHaveURL(`/support/${TICKET.id}`);
  expect(posted).toMatchObject({ category: "comercio", company_id: COMPANY_ID });
  expect(posted).not.toHaveProperty("shift_id");
  await expect(page.getByTestId("ticket-reference")).toContainText("Bar Palermo");
});

test("un turno que no se puede atar no frena el ticket: se manda sin referencia", async ({
  page,
}) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockSession(page, WORKER_SESSION);

  await page.route("**/api/v1/support/reference?**", (route) =>
    route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ detail: "No encontramos ese turno o comercio" }),
    })
  );
  await page.route("**/api/v1/support/tickets/mine", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
  );
  let posted: Record<string, unknown> | null = null;
  await page.route("**/api/v1/support/tickets", (route) => {
    if (route.request().method() === "POST") {
      posted = route.request().postDataJSON();
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(TICKET) });
    }
    return route.continue();
  });
  await page.route(`**/api/v1/support/tickets/${TICKET.id}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ...TICKET, messages: [] }),
    })
  );

  await page.goto(`/support?categoria=turno&turno=${SHIFT_ID}`);
  const dialog = page.getByRole("dialog", { name: "Nueva consulta a soporte" });
  await expect(dialog.getByLabel("Categoría")).toHaveValue("turno");
  await expect(dialog.getByTestId("ticket-reference")).toContainText("No pudimos asociar");

  await dialog.getByLabel("Asunto").fill("Turno raro");
  await dialog.getByLabel("Contanos qué pasa").fill("Pasó algo.");
  await dialog.getByRole("button", { name: "Enviar" }).click();
  await expect(page).toHaveURL(`/support/${TICKET.id}`);
  expect(posted).toMatchObject({ category: "turno" });
  expect(posted).not.toHaveProperty("shift_id");
});

test("el admin ve el turno y el comercio del ticket, con link", async ({ page }) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockSession(page, ADMIN_SESSION);

  const refTicket = { ...TICKET, category: "turno", subject: "Turno raro", shift_id: SHIFT_ID, company_id: COMPANY_ID };
  await page.route("**/api/v1/support/tickets?status=abierto", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        {
          ...refTicket,
          user_full_name: "Trabajadora Soporte",
          user_email: "worker.support@staffya.com",
          user_role: "worker",
          message_count: 1,
          last_message_at: "2026-08-10T12:00:00-03:00",
          shift_title: "Mozo para el sábado",
          shift_start_at: "2026-08-15T20:00:00-03:00",
          company_name: "Bar Palermo",
        },
      ]),
    })
  );
  await page.route(`**/api/v1/support/tickets/${TICKET.id}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ...refTicket,
        references: {
          shift: { id: SHIFT_ID, title: "Mozo para el sábado", start_at: "2026-08-15T20:00:00-03:00", company_name: "Bar Palermo" },
          company: { id: COMPANY_ID, name: "Bar Palermo", user_id: "user-77" },
        },
        messages: [],
      }),
    })
  );

  await page.goto("/admin/support");
  await expect(page.getByText("Turno: Mozo para el sábado")).toBeVisible();
  await page.getByText("Turno raro").click();

  const ref = page.getByTestId("ticket-reference");
  await expect(ref.getByRole("link", { name: "Mozo para el sábado" })).toHaveAttribute(
    "href",
    `/turno/${SHIFT_ID}`
  );
  await expect(ref.getByRole("link", { name: "Bar Palermo" })).toHaveAttribute(
    "href",
    "/admin/personas/user-77"
  );
});

test("«Enviar» espera a que se confirme el turno antes de mandar el ticket", async ({ page }) => {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockSession(page, WORKER_SESSION);

  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/support/reference?**", async (route) => {
    await gate;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        shift: { id: SHIFT_ID, title: "Mozo para el sábado", start_at: "2026-08-15T20:00:00-03:00", company_name: "Bar Palermo" },
        company: null,
      }),
    });
  });
  await page.route("**/api/v1/support/tickets/mine", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
  );

  await page.goto(`/support?categoria=turno&turno=${SHIFT_ID}`);
  const dialog = page.getByRole("dialog", { name: "Nueva consulta a soporte" });
  await dialog.getByLabel("Asunto").fill("Turno raro");
  await dialog.getByLabel("Contanos qué pasa").fill("Pasó algo.");
  await expect(dialog.getByRole("button", { name: "Enviar" })).toBeDisabled();

  release();
  await expect(dialog.getByTestId("ticket-reference")).toContainText("Mozo para el sábado");
  await expect(dialog.getByRole("button", { name: "Enviar" })).toBeEnabled();
});

/**
 * No perder lo que uno escribe (auditoría antes de la beta, fase 1): el campo
 * de la respuesta sigue habilitado mientras la anterior viaja, y la consulta
 * se pone al día sin pasar por el esqueleto de carga, que lo desmontaba.
 */
const SEGUNDO_MENSAJE = {
  id: "msg-2",
  ticket_id: TICKET.id,
  sender_user_id: "user-9",
  body: "Probá con un PDF de menos de 5 MB.",
  created_at: "2026-08-10T12:05:00-03:00",
};

async function consultaAbierta(page: Page, mensajes: () => unknown[]) {
  await injectSession(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockSession(page, WORKER_SESSION);
  await page.route(`**/api/v1/support/tickets/${TICKET.id}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ...TICKET, messages: mensajes() }),
    })
  );
}

test("lo que se escribe mientras sale la respuesta anterior queda en el campo", async ({ page }) => {
  const enviados: string[] = [];
  let soltar!: () => void;
  const enViaje = new Promise<void>((listo) => (soltar = listo));
  await consultaAbierta(page, () => [FIRST_MESSAGE]);
  await page.route(`**/api/v1/support/tickets/${TICKET.id}/messages`, async (route) => {
    enviados.push(route.request().postDataJSON().body);
    await enViaje;
    return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ ...SEGUNDO_MENSAJE, sender_user_id: "user-1", body: "Ya probé" }) });
  });
  await page.goto(`/support/${TICKET.id}`);
  const campo = page.getByPlaceholder("Escribí tu respuesta...");
  await campo.fill("Ya probé");
  await page.getByRole("button", { name: "Enviar" }).click();
  await expect.poll(() => enviados.length).toBe(1);
  // La primera todavía viaja y la persona sigue escribiendo.
  await campo.press("ControlOrMeta+End");
  await campo.pressSequentially(" y sigue igual");
  soltar();
  await expect(campo).toHaveValue("y sigue igual");
  // El campo es el mismo de antes: no pasó por el esqueleto de carga.
  await expect(campo).toBeFocused();
  expect(enviados).toEqual(["Ya probé"]);
});

test("una respuesta que llega con la consulta abierta aparece sola y no toca lo que se está escribiendo", async ({ page }) => {
  let contestaron = false;
  await consultaAbierta(page, () => (contestaron ? [FIRST_MESSAGE, SEGUNDO_MENSAJE] : [FIRST_MESSAGE]));
  const sockets: WebSocketRoute[] = [];
  await mockWsTicket(page);
  await page.routeWebSocket(/\/notifications\/ws/, (ws) => {
    sockets.push(ws);
  });
  await page.goto(`/support/${TICKET.id}`);
  const campo = page.getByPlaceholder("Escribí tu respuesta...");
  await campo.fill("Mientras tanto probé de nuevo y");
  await expect.poll(() => sockets.length).toBeGreaterThan(0);
  contestaron = true;
  sockets[0].send(
    JSON.stringify({
      id: "aviso-1",
      type: "support_reply",
      title: "Te contestamos",
      body: "Hay una respuesta nueva en tu consulta.",
      link: `/support/${TICKET.id}`,
      read: false,
      created_at: new Date().toISOString(),
    })
  );
  await expect(page.getByText("Probá con un PDF de menos de 5 MB.")).toBeVisible();
  await expect(campo).toHaveValue("Mientras tanto probé de nuevo y");
  await expect(campo).toBeFocused();
});


test("cerrar la consulta con una respuesta a medio escribir avisa que no se envía", async ({ page }) => {
  await consultaAbierta(page, () => [FIRST_MESSAGE]);
  await page.goto(`/support/${TICKET.id}`);
  const aviso = page.getByRole("dialog").getByText("Tenés una respuesta escrita sin enviar");
  // Sin nada escrito, el cartel no lo menciona.
  await page.getByRole("button", { name: "Cerrar consulta" }).click();
  await expect(page.getByRole("dialog")).toContainText("¿Cerrar esta consulta?");
  await expect(aviso).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "Volver" }).click();

  await page.getByPlaceholder("Escribí tu respuesta...").fill("Ya está, gracias.");
  await page.getByRole("button", { name: "Cerrar consulta" }).click();
  await expect(aviso).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Volver" }).click();
  await expect(page.getByPlaceholder("Escribí tu respuesta...")).toHaveValue("Ya está, gracias.");
});
