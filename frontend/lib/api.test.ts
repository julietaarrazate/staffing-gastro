import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  api,
  ApiError,
  backgroundApi,
  bindSessionToken,
  isServerBusy,
  isRateLimited,
  isTransientFailure,
  SERVER_BUSY_MESSAGE,
  NetworkError,
  parseErrorDetail,
  nuevaSesionEnCookie,
  pedirPaseDeSocket,
  SESSION_ACCOUNT_MISMATCH_CODE,
  SESSION_EXPIRED_CODE,
  SESSION_EXPIRED_MESSAGE,
  setAccountMismatchHandler,
  setSessionAccount,
  setTermsRequiredHandler,
  setTwoFactorGateHandler,
  setUnauthorizedHandler,
  TERMS_REQUIRED_CODE,
  ACCOUNT_HEADER,
  APP_HEADER,
  boundSessionToken,
  sesionFrenadaPorTerminos,
} from "@/lib/api";

function jsonResponse(status: number, body: unknown = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const fail = (p: Promise<unknown>) =>
  p.then(
    () => {
      throw new Error("tenía que fallar");
    },
    (e: unknown) => e as ApiError
  );

function headersOf(call: unknown[]): Record<string, string> {
  return (call[1] as RequestInit).headers as Record<string, string>;
}

describe("token de la sesión", () => {
  const fetchMock = vi.fn();
  let sesion: string;

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    sesion = nuevaSesionEnCookie();
    bindSessionToken(sesion);
    setUnauthorizedHandler(null);
    setAccountMismatchHandler(null);
    setTermsRequiredHandler(null);
    setTwoFactorGateHandler(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    bindSessionToken(null);
    setUnauthorizedHandler(null);
    setAccountMismatchHandler(null);
    setTermsRequiredHandler(null);
    setTwoFactorGateHandler(null);
  });

  it("un pedido de la sesión en cookie sale sin Authorization y con la marca de la app", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200, { ok: true }));

    await api.get("/x", sesion);

    const headers = headersOf(fetchMock.mock.calls[0]);
    expect(headers.Authorization).toBeUndefined();
    expect(headers[APP_HEADER]).toBe("1");
    expect(headers[ACCOUNT_HEADER]).toBeUndefined();
    expect((fetchMock.mock.calls[0][1] as RequestInit).credentials).toBe("include");
  });

  it("después de setSessionAccount el pedido dice de qué cuenta es la sesión", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200));

    setSessionAccount("cuenta-1");
    await api.get("/x", sesion);

    const headers = headersOf(fetchMock.mock.calls[0]);
    expect(headers[ACCOUNT_HEADER]).toBe("cuenta-1");
    expect(headers[APP_HEADER]).toBe("1");
    expect(headers.Authorization).toBeUndefined();
  });

  it("el identificador de una sesión anterior no sale: 401 session_expired sin llamar a fetch", async () => {
    const vieja = sesion;
    bindSessionToken(nuevaSesionEnCookie());

    const err = await fail(api.get("/x", vieja));

    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(401);
    expect(err.code).toBe(SESSION_EXPIRED_CODE);
    expect(err.message).toBe(SESSION_EXPIRED_MESSAGE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sin sesión enlazada, el identificador de una sesión tampoco sale", async () => {
    bindSessionToken(null);

    const err = await fail(api.get("/x", sesion));

    expect(err.code).toBe(SESSION_EXPIRED_CODE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("un token común sale en Authorization, sin marca ni cuenta", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200));
    setSessionAccount("cuenta-1");

    await api.get("/auth/me", "recien-logueado");

    const headers = headersOf(fetchMock.mock.calls[0]);
    expect(headers.Authorization).toBe("Bearer recien-logueado");
    expect(headers[APP_HEADER]).toBeUndefined();
    expect(headers[ACCOUNT_HEADER]).toBeUndefined();
  });

  it("sin token: sólo /auth/refresh y /auth/logout llevan la marca de la app", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200));

    await api.post("/auth/refresh");
    await api.post("/auth/logout");
    await api.post("/auth/login", { email: "a@b.com", password: "x" });
    await api.get("/publico");

    const [refresh, logout, login, publico] = fetchMock.mock.calls.map(headersOf);
    expect(refresh[APP_HEADER]).toBe("1");
    expect(logout[APP_HEADER]).toBe("1");
    expect(login[APP_HEADER]).toBeUndefined();
    expect(publico[APP_HEADER]).toBeUndefined();
    for (const h of [refresh, logout, login, publico]) {
      expect(h.Authorization).toBeUndefined();
      expect(h[ACCOUNT_HEADER]).toBeUndefined();
    }
  });

  it("tras bindSessionToken(null) la cuenta recordada se olvida", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200));
    setSessionAccount("cuenta-1");
    bindSessionToken(null);

    const otra = nuevaSesionEnCookie();
    bindSessionToken(otra);
    await api.get("/x", otra);
    expect(headersOf(fetchMock.mock.calls[0])[ACCOUNT_HEADER]).toBeUndefined();

    // Y la misma sesión, vuelta a enlazar, tampoco la recuerda.
    bindSessionToken(null);
    bindSessionToken(sesion);
    await api.get("/x", sesion);
    expect(headersOf(fetchMock.mock.calls[1])[ACCOUNT_HEADER]).toBeUndefined();
  });

  it("setSessionAccount no hace nada con «Ver como» en curso", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200));
    bindSessionToken("token-impersonado");
    setSessionAccount("cuenta-vista");

    await api.get("/x", "token-impersonado");
    bindSessionToken(sesion);
    await api.get("/x", sesion);

    expect(headersOf(fetchMock.mock.calls[0])[ACCOUNT_HEADER]).toBeUndefined();
    expect(headersOf(fetchMock.mock.calls[1])[ACCOUNT_HEADER]).toBeUndefined();
  });

  it("boundSessionToken devuelve la sesión enlazada", () => {
    expect(boundSessionToken()).toBe(sesion);
    bindSessionToken(null);
    expect(boundSessionToken()).toBeNull();
  });

  it("ante un 401 renueva una vez y reintenta con el mismo identificador", async () => {
    const renew = vi.fn(async () => true);
    setUnauthorizedHandler(renew);
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { detail: "Not authenticated" }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));

    const result = await api.get<{ ok: boolean }>("/x", sesion);

    expect(result).toEqual({ ok: true });
    expect(renew).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const reintento = headersOf(fetchMock.mock.calls[1]);
    expect(reintento.Authorization).toBeUndefined();
    expect(reintento[APP_HEADER]).toBe("1");
  });

  it("varias requests con 401 a la vez comparten una sola renovación", async () => {
    let resolveRenew: (ok: boolean) => void = () => {};
    const renew = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveRenew = resolve;
        })
    );
    setUnauthorizedHandler(renew);
    let renovada = false;
    fetchMock.mockImplementation(async () => (renovada ? jsonResponse(200) : jsonResponse(401)));

    const pending = Promise.all([api.get("/a", sesion), api.get("/b", sesion)]);
    await vi.waitFor(() => expect(renew).toHaveBeenCalled());
    renovada = true;
    resolveRenew(true);
    await pending;

    expect(renew).toHaveBeenCalledTimes(1);
  });

  it("si la sesión terminó (renovación en false), la pantalla recibe 401 session_expired", async () => {
    setUnauthorizedHandler(async () => false);
    fetchMock.mockImplementation(async () => jsonResponse(401, { detail: "Not authenticated" }));

    const err = await fail(api.get("/x", sesion));

    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(401);
    expect(err.code).toBe(SESSION_EXPIRED_CODE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("no reintenta en bucle si tras renovar también da 401", async () => {
    setUnauthorizedHandler(async () => true);
    fetchMock.mockImplementation(async () => jsonResponse(401));

    await expect(api.get("/x", sesion)).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("un 401 con un token ajeno no dispara la renovación", async () => {
    const renew = vi.fn(async () => true);
    setUnauthorizedHandler(renew);
    fetchMock.mockImplementation(async () => jsonResponse(401));

    await expect(api.get("/x", "otro")).rejects.toBeInstanceOf(ApiError);
    expect(renew).not.toHaveBeenCalled();
  });

  it("session_account_mismatch en un pedido de la sesión en curso avisa al manejador", async () => {
    const mismatch = vi.fn();
    setAccountMismatchHandler(mismatch);
    fetchMock.mockResolvedValue(
      jsonResponse(409, { detail: { code: SESSION_ACCOUNT_MISMATCH_CODE, message: "Otra cuenta" } })
    );

    const err = await fail(api.get("/x", sesion));

    expect(err.status).toBe(409);
    expect(err.code).toBe(SESSION_ACCOUNT_MISMATCH_CODE);
    expect(mismatch).toHaveBeenCalledTimes(1);
  });

  it("session_account_mismatch de un pedido que ya no es de la sesión en curso no avisa", async () => {
    const mismatch = vi.fn();
    setAccountMismatchHandler(mismatch);
    let soltar: () => void = () => {};
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          soltar = () =>
            resolve(
              jsonResponse(409, { detail: { code: SESSION_ACCOUNT_MISMATCH_CODE, message: "x" } })
            );
        })
    );

    const pendiente = fail(api.get("/x", sesion));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    bindSessionToken(nuevaSesionEnCookie());
    soltar();
    const err = await pendiente;

    expect(err.status).toBe(409);
    expect(mismatch).not.toHaveBeenCalled();
  });

  it("session_account_mismatch con un token común tampoco avisa", async () => {
    const mismatch = vi.fn();
    setAccountMismatchHandler(mismatch);
    fetchMock.mockResolvedValue(
      jsonResponse(409, { detail: { code: SESSION_ACCOUNT_MISMATCH_CODE, message: "x" } })
    );

    await fail(api.get("/x", "tok"));

    expect(mismatch).not.toHaveBeenCalled();
  });

  it("un 409 con otro código no avisa al manejador de cuenta", async () => {
    const mismatch = vi.fn();
    setAccountMismatchHandler(mismatch);
    fetchMock.mockImplementation(async () => jsonResponse(409, { detail: { code: "otro", message: "x" } }));

    await fail(api.get("/x", sesion));

    expect(mismatch).not.toHaveBeenCalled();
  });

  it("un 403 terms_acceptance_required avisa al manejador de Términos y llega a la pantalla", async () => {
    const terms = vi.fn();
    setTermsRequiredHandler(terms);
    fetchMock.mockResolvedValue(
      jsonResponse(403, { detail: { code: TERMS_REQUIRED_CODE, message: "Aceptá los Términos" } })
    );

    expect(sesionFrenadaPorTerminos()).toBe(false);
    const err = await fail(api.get("/x", sesion));

    expect(err.status).toBe(403);
    expect(err.code).toBe(TERMS_REQUIRED_CODE);
    expect(terms).toHaveBeenCalledTimes(1);
    expect(sesionFrenadaPorTerminos()).toBe(true);
    bindSessionToken(nuevaSesionEnCookie());
    expect(sesionFrenadaPorTerminos()).toBe(false);
  });

  it("el 403 de Términos se anota aunque no haya manejador registrado", async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse(403, { detail: { code: TERMS_REQUIRED_CODE, message: "x" } })
    );

    await fail(api.get("/x", sesion));

    expect(sesionFrenadaPorTerminos()).toBe(true);
  });

  it("un 403 de Términos de un pedido que ya no es de la sesión en curso no frena ni avisa", async () => {
    const terms = vi.fn();
    setTermsRequiredHandler(terms);
    let soltar: () => void = () => {};
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          soltar = () =>
            resolve(jsonResponse(403, { detail: { code: TERMS_REQUIRED_CODE, message: "x" } }));
        })
    );

    const pendiente = fail(api.get("/x", sesion));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    // La sesión cambia de manos mientras el pedido sigue en vuelo.
    bindSessionToken(nuevaSesionEnCookie());
    soltar();
    const err = await pendiente;

    expect(err.status).toBe(403);
    expect(err.code).toBe(TERMS_REQUIRED_CODE);
    expect(terms).not.toHaveBeenCalled();
    expect(sesionFrenadaPorTerminos()).toBe(false);
  });

  it("un 403 con otro código no avisa al manejador de Términos", async () => {
    const terms = vi.fn();
    setTermsRequiredHandler(terms);
    fetchMock.mockImplementation(async () => jsonResponse(403, { detail: { code: "otro", message: "x" } }));

    await fail(api.get("/x", sesion));

    expect(terms).not.toHaveBeenCalled();
  });

  it("pedirPaseDeSocket hace POST a /auth/ws-ticket con la sesión en cookie y devuelve el ticket", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200, { ticket: "pase-1" }));
    setSessionAccount("cuenta-1");

    const ticket = await pedirPaseDeSocket(sesion);

    expect(ticket).toBe("pase-1");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url.endsWith("/auth/ws-ticket")).toBe(true);
    expect(init.method).toBe("POST");
    const headers = headersOf(fetchMock.mock.calls[0]);
    expect(headers.Authorization).toBeUndefined();
    expect(headers[APP_HEADER]).toBe("1");
    expect(headers[ACCOUNT_HEADER]).toBe("cuenta-1");
  });

  it("pedirPaseDeSocket con un token común lo manda en Authorization", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200, { ticket: "pase-2" }));

    await pedirPaseDeSocket("token-impersonado");

    expect(headersOf(fetchMock.mock.calls[0]).Authorization).toBe("Bearer token-impersonado");
  });

  it("un 403 de dos pasos al pedir el pase no avisa al candado, y el error llega igual", async () => {
    const gate = vi.fn();
    setTwoFactorGateHandler(gate);
    fetchMock.mockResolvedValue(
      jsonResponse(403, { detail: { code: "two_factor_required", message: "Volvé a ingresar" } })
    );

    const err = await fail(pedirPaseDeSocket(sesion));

    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("two_factor_required");
    expect(gate).not.toHaveBeenCalled();
  });

  it("el pedido del pase sale con tope: si el servidor no contesta en 12 s, se corta con un error de conexión", async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError"))
            );
          })
      );

      const resultado = fail(pedirPaseDeSocket(sesion));
      await vi.advanceTimersByTimeAsync(11_999);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      let terminado = false;
      void resultado.then(() => (terminado = true));
      await Promise.resolve();
      expect(terminado).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      const err = await resultado;
      expect(err).toBeInstanceOf(NetworkError);
    } finally {
      vi.useRealTimers();
    }
  });

  it("si el pase da 401, renueva la sesión y lo vuelve a pedir", async () => {
    setUnauthorizedHandler(async () => true);
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401))
      .mockResolvedValueOnce(jsonResponse(200, { ticket: "pase-3" }));

    expect(await pedirPaseDeSocket(sesion)).toBe("pase-3");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("isTransientFailure", () => {
  it("un backend que no está (sin red, timeout o arrancando en frío) es transitorio", () => {
    expect(isTransientFailure(new NetworkError("sin red"))).toBe(true);
    for (const status of [500, 502, 503, 504, 408, 429]) {
      expect(isTransientFailure(new ApiError(status, "x"))).toBe(true);
    }
  });

  it("un rechazo de auth o un error de negocio no es transitorio", () => {
    for (const status of [400, 401, 403, 404, 409, 422]) {
      expect(isTransientFailure(new ApiError(status, "x"))).toBe(false);
    }
    expect(isTransientFailure(new Error("otra cosa"))).toBe(false);
  });
});

describe("errores con código (verificación en dos pasos, ADR-0023)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setTwoFactorGateHandler(null);
  });

  it("lee el mensaje y el código del detail", () => {
    expect(parseErrorDetail("Credenciales inválidas")).toEqual({ message: "Credenciales inválidas" });
    expect(parseErrorDetail({ code: "two_factor_required", message: "Volvé a ingresar" })).toEqual({
      code: "two_factor_required",
      message: "Volvé a ingresar",
    });
    expect(parseErrorDetail([{ loc: ["body"], msg: "x" }])).toEqual({ message: "Revisá los datos." });
  });

  it("un 422 con tipo propio del backend muestra su mensaje", () => {
    expect(
      parseErrorDetail([{ type: "zona_requerida", loc: ["body"], msg: "Elegí la zona del evento" }])
    ).toEqual({ message: "Elegí la zona del evento" });
  });

  // La forma que manda de verdad el backend (`backend/app/main.py`,
  // `handle_validation_error`): `{type, loc, msg}` y, sólo si hay cotas
  // numéricas del esquema, `ctx` con ellas. Nunca `input` ni textos en `ctx`.
  describe("422 de Pydantic traducido por tipo", () => {
    const msg = (detail: unknown) => parseErrorDetail(detail).message;

    it("mail sin dominio (sin ctx: el backend no manda el motivo)", () => {
      expect(
        msg([
          {
            type: "value_error",
            loc: ["body", "email"],
            msg: "value is not a valid email address: The part after the @-sign is not valid. It should have a period.",
          },
        ])
      ).toBe("Mail: tiene que ser un mail válido");
    });

    it("texto largo y corto, con las cotas que manda el backend", () => {
      expect(
        msg([
          { type: "string_too_long", loc: ["body", "body"], msg: "String should have at most 2000 characters", ctx: { max_length: 2000 } },
        ])
      ).toBe("Mensaje: máximo 2000 caracteres");
      expect(
        msg([
          { type: "string_too_short", loc: ["body", "password"], msg: "String should have at least 8 characters", ctx: { min_length: 8 } },
        ])
      ).toBe("Contraseña: mínimo 8 caracteres");
      expect(
        msg([
          { type: "string_too_short", loc: ["body", "full_name"], msg: "String should have at least 1 character", ctx: { min_length: 1 } },
        ])
      ).toBe("Nombre: no puede estar vacío");
      expect(
        msg([{ type: "string_too_short", loc: ["body", "text"], msg: "String should have at least 3 characters", ctx: { min_length: 3 } }])
      ).toBe("Texto: mínimo 3 caracteres");
    });

    it("sin cotas (un backend viejo) no inventa: una contraseña corta no es «vacía»", () => {
      expect(msg([{ type: "string_too_short", loc: ["body", "password"], msg: "String should have at least 8 characters" }])).toBe(
        "Contraseña: es demasiado corto"
      );
      expect(msg([{ type: "string_too_long", loc: ["body", "body"], msg: "x" }])).toBe("Mensaje: es demasiado largo");
    });

    it("números: entre dos cotas cuando el campo tiene rango", () => {
      expect(
        msg([
          { type: "less_than_equal", loc: ["body", "roles", 0, "count"], msg: "Input should be less than or equal to 50", ctx: { le: 50 } },
        ])
      ).toBe("Cantidad: entre 1 y 50");
      expect(
        msg([
          { type: "greater_than_equal", loc: ["body", "years_experience"], msg: "x", ctx: { ge: 0 } },
        ])
      ).toBe("Años de experiencia: entre 0 y 80");
      expect(msg([{ type: "greater_than_equal", loc: ["body", "pay_amount"], msg: "x", ctx: { ge: 0 } }])).toBe("Pago: mínimo 0");
      expect(msg([{ type: "less_than_equal", loc: ["body", "latitude"], msg: "x", ctx: { le: 90 } }])).toBe("Máximo 90");
    });

    it("falta un dato, número ilegible, fecha ilegible", () => {
      expect(msg([{ type: "missing", loc: ["body", "email"], msg: "Field required" }])).toBe("Mail: falta completarlo");
      expect(msg([{ type: "int_parsing", loc: ["body", "years_experience"], msg: "Input should be a valid integer, unable to parse string as an integer" }])).toBe(
        "Años de experiencia: tiene que ser un número"
      );
      expect(msg([{ type: "datetime_from_date_parsing", loc: ["body", "start_at"], msg: "x" }])).toBe(
        "Inicio: tiene que ser una fecha válida"
      );
    });

    it("el texto de un validador nunca se muestra, aunque llegara en `ctx`", () => {
      expect(
        msg([
          {
            type: "value_error",
            loc: ["body", "photo_url"],
            msg: "Value error, La dirección tiene que empezar con https://",
            ctx: { error: "La dirección tiene que empezar con https://" },
          },
        ])
      ).toBe("Revisá los datos.");
    });

    it("varios errores se unen sin repetir; tipo desconocido es «Revisá los datos.»", () => {
      expect(
        msg([
          { type: "value_error", loc: ["body", "email"], msg: "x" },
          { type: "string_too_long", loc: ["body", "full_name"], msg: "x", ctx: { max_length: 255 } },
        ])
      ).toBe("Mail: tiene que ser un mail válido · Nombre: máximo 255 caracteres");
      const raro = msg([{ type: "tipo_nuevo", loc: ["body", "x"], msg: "Some English message" }]);
      expect(raro).toBe("Revisá los datos.");
      expect(msg([{ type: "value_error", loc: ["body", "x"], msg: "Value error, in English" }])).toBe("Revisá los datos.");
    });
  });

  it("un 403 del candado avisa al manejador y llega a la pantalla con su código", async () => {
    const gate = vi.fn();
    setTwoFactorGateHandler(gate);
    fetchMock.mockResolvedValueOnce(
      jsonResponse(403, {
        detail: { code: "two_factor_setup_required", message: "Activá la verificación" },
      })
    );
    const err = (await api.get("/admin/stats", "tok").catch((e: unknown) => e as ApiError)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("two_factor_setup_required");
    expect(err.message).toBe("Activá la verificación");
    expect(gate).toHaveBeenCalledWith("two_factor_setup_required");
  });

  it("un pedido que la app hace por su cuenta no avisa al manejador, y el error le llega igual", async () => {
    const gate = vi.fn();
    setTwoFactorGateHandler(gate);
    const candado = () =>
      jsonResponse(403, {
        detail: { code: "two_factor_required", message: "Volvé a ingresar" },
      });
    fetchMock.mockImplementation(async () => candado());

    const alta = (await backgroundApi
      .post("/push/subscribe", { endpoint: "https://push.example/x" }, "tok")
      .catch((e: unknown) => e as ApiError)) as ApiError;
    // La baja va sin sesión (`token: null`): sale sin `Authorization`.
    const baja = (await backgroundApi
      .post("/push/release", { endpoint: "https://push.example/x" }, null)
      .catch((e: unknown) => e as ApiError)) as ApiError;

    expect(alta.code).toBe("two_factor_required");
    expect(baja.code).toBe("two_factor_required");
    expect(
      fetchMock.mock.calls.map(
        ([, init]) => ((init as RequestInit).headers as Record<string, string>).Authorization
      )
    ).toEqual(["Bearer tok", undefined]);
    // Nadie pidió esto desde una pantalla: no puede llevar al alta ni cerrar
    // la sesión. El candado lo dispara el primer pedido que sí hace una.
    expect(gate).not.toHaveBeenCalled();
  });

  it("otros errores con código no tocan la sesión", async () => {
    const gate = vi.fn();
    setTwoFactorGateHandler(gate);
    fetchMock.mockResolvedValueOnce(
      jsonResponse(401, {
        detail: { code: "two_factor_challenge_invalid", message: "El ingreso venció." },
      })
    );
    const err = (await api.post("/auth/2fa/verify", { code: "1" }).catch((e: unknown) => e as ApiError)) as ApiError;
    expect(err.code).toBe("two_factor_challenge_invalid");
    expect(gate).not.toHaveBeenCalled();
  });
});

describe("errores del servidor y sin conexión (U113, U144)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    bindSessionToken(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sin red: NetworkError con mensaje claro en español", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const err = await fail(api.get("/x"));
    expect(err).toBeInstanceOf(NetworkError);
    expect(err.message).toMatch(/no hay conexión/i);
  });

  it("502 con statusText en inglés nunca muestra «Bad Gateway»", async () => {
    fetchMock.mockResolvedValue(new Response("<html>", { status: 502, statusText: "Bad Gateway" }));
    const err = await fail(api.get("/x"));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).not.toMatch(/bad gateway/i);
    expect(err.message).toMatch(/servidor no está disponible/i);
  });

  it("500 con detail en inglés se traduce; con detail propio en español se respeta", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { detail: "Internal Server Error" }));
    expect((await fail(api.get("/x"))).message).toMatch(/falló de nuestro lado/i);
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { detail: "No se pudo enviar el mail." }));
    expect((await fail(api.get("/x"))).message).toBe("No se pudo enviar el mail.");
  });

  it("429 sin tiempo en el detail agrega cuánto esperar desde Retry-After", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ detail: "Demasiados intentos." }), {
        status: 429,
        headers: { "Content-Type": "application/json", "Retry-After": "120" },
      })
    );
    const err = await fail(api.get("/x"));
    expect(err.message).toBe("Demasiados intentos. Esperá 2 minutos y volvé a probar.");
  });

  it("429 cuyo detail ya dice cuánto, no se repite", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ detail: "Esperá 15 minutos y volvé a probar." }), {
        status: 429,
        headers: { "Content-Type": "application/json", "Retry-After": "900" },
      })
    );
    const err = await fail(api.get("/x"));
    expect(err.message).toBe("Esperá 15 minutos y volvé a probar.");
  });

  describe("503 server_busy", () => {
    const busy = (retryAfter?: string) =>
      new Response(
        JSON.stringify({ detail: { code: "server_busy", message: "Está entrando mucha gente. Probá de nuevo en unos segundos." } }),
        {
          status: 503,
          headers: { "Content-Type": "application/json", ...(retryAfter === undefined ? {} : { "Retry-After": retryAfter }) },
        }
      );

    it("trae el texto exacto, sin «Esperá N segundos» y los segundos de Retry-After", async () => {
      fetchMock.mockResolvedValue(busy("5"));
      const err = await fail(api.post("/auth/register", {}));
      expect(err.message).toBe("Está entrando mucha gente. Probá de nuevo en unos segundos.");
      expect(err.message).toBe(SERVER_BUSY_MESSAGE);
      expect(err.message).not.toMatch(/esperá|demasiados/i);
      expect(err.retryAfterSeconds).toBe(5);
      expect(isServerBusy(err)).toBe(true);
      expect(isRateLimited(err)).toBe(false);
    });

    it("lee otros segundos; sin Retry-After o con uno inválido espera 5", async () => {
      fetchMock.mockResolvedValueOnce(busy("12"));
      expect((await fail(api.get("/x"))).retryAfterSeconds).toBe(12);
      for (const valor of [undefined, "", "abc", "0", "-3"]) {
        fetchMock.mockResolvedValueOnce(busy(valor));
        expect((await fail(api.get("/x"))).retryAfterSeconds).toBe(5);
      }
    });

    it("acota la espera a 60 s: valores enormes no traban ni desbordan", async () => {
      for (const [valor, esperado] of [["1e9", 60], ["86400", 60], ["3000000", 60], ["60", 60], ["61", 60], ["59", 59]] as const) {
        fetchMock.mockResolvedValueOnce(busy(valor));
        expect((await fail(api.get("/x"))).retryAfterSeconds).toBe(esperado);
      }
    });

    it("el 503 sin código (Render arrancando) no cambia", async () => {
      fetchMock.mockResolvedValue(
        new Response("<html>", { status: 503, statusText: "Service Unavailable", headers: { "Retry-After": "5" } })
      );
      const err = await fail(api.get("/x"));
      expect(err.message).toMatch(/servidor no está disponible/i);
      expect(err.retryAfterSeconds).toBeUndefined();
      expect(isServerBusy(err)).toBe(false);
    });

    it("un 503 con otro código tampoco es server_busy", async () => {
      fetchMock.mockResolvedValue(jsonResponse(503, { detail: { code: "otra", message: "Mantenimiento." } }));
      const err = await fail(api.get("/x"));
      expect(err.message).toBe("Mantenimiento.");
      expect(isServerBusy(err)).toBe(false);
    });
  });
});

describe("GET idénticos en vuelo", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    bindSessionToken(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("dos pedidos iguales a la vez salen una sola vez y cada uno recibe su copia", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200, { id: 1, items: [1, 2] }));

    const [a, b] = await Promise.all([
      api.get<{ items: number[] }>("/workers/me/profile", "t1"),
      api.get<{ items: number[] }>("/workers/me/profile", "t1"),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    a.items.push(3);
    expect(b.items).toEqual([1, 2]);
  });

  it("no comparte entre cuentas ni entre rutas, y no guarda nada una vez resuelto", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200, { ok: true }));

    await Promise.all([api.get("/auth/me", "t1"), api.get("/auth/me", "t2"), api.get("/otra", "t1")]);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    await api.get("/auth/me", "t1");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("una mutación en el medio corta el compartido: el GET siguiente va al servidor", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200, { ok: true }));

    const antes = api.get("/shifts/me", "t1");
    await api.post("/shifts", { x: 1 }, "t1");
    const despues = api.get("/shifts/me", "t1");
    await Promise.all([antes, despues]);

    expect(fetchMock.mock.calls.filter((c) => (c[1] as RequestInit).method === "GET")).toHaveLength(2);
  });

  it("un GET que salió DURANTE una mutación no se comparte con el que se pide cuando ya terminó", async () => {
    // El servidor confirma la mutación recién al responder el POST: lo que
    // se leyó antes trae la versión vieja.
    let version = 0;
    let terminarPost: () => void = () => {};
    let terminarGetViejo: () => void = () => {};
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      if (init.method === "POST") {
        return new Promise((r) => (terminarPost = () => (version++, r(jsonResponse(200, {})))));
      }
      const leida = version;
      if (leida === 0) return new Promise((r) => (terminarGetViejo = () => r(jsonResponse(200, { version: leida }))));
      return Promise.resolve(jsonResponse(200, { version: leida }));
    });

    const post = api.post("/workers/me/available", { x: 1 }, "t1");
    const durante = api.get<{ version: number }>("/workers/me/profile", "t1");
    terminarPost();
    await post;
    const despues = api.get<{ version: number }>("/workers/me/profile", "t1");
    terminarGetViejo();

    expect((await durante).version).toBe(0);
    expect((await despues).version).toBe(1);
    expect(fetchMock.mock.calls.filter((c) => (c[1] as RequestInit).method === "GET")).toHaveLength(2);
  });

  it("getFresco nunca se suma a uno en vuelo (leer justo antes de escribir)", async () => {
    fetchMock.mockImplementation(async () => jsonResponse(200, { ok: true }));

    await Promise.all([api.get("/workers/me/profile", "t1"), api.getFresco("/workers/me/profile", "t1")]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("con un solo interesado no copia: recibe el objeto tal cual", async () => {
    const respuesta = { items: [1] };
    fetchMock.mockImplementation(async () => Object.assign(jsonResponse(200, {}), { json: async () => respuesta }));

    expect(await api.get("/x", "t1")).toBe(respuesta);
  });

  it("si falla, el error les llega a todos y el siguiente pedido reintenta", async () => {
    fetchMock.mockImplementationOnce(async () => jsonResponse(500, { detail: "boom" }));
    fetchMock.mockImplementation(async () => jsonResponse(200, { ok: true }));

    const resultados = await Promise.allSettled([api.get("/x", "t1"), api.get("/x", "t1")]);
    expect(resultados.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await expect(api.get("/x", "t1")).resolves.toEqual({ ok: true });
  });
});
