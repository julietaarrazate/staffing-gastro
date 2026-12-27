import { afterEach, describe, expect, it } from "vitest";
import { setTurnstileToken, turnstileHeaders } from "./turnstile";

describe("turnstileHeaders", () => {
  afterEach(() => setTurnstileToken(null));

  it("sin token no manda nada", () => {
    expect(turnstileHeaders("/auth/login")).toEqual({});
  });

  it("manda el token sólo a login, registro, recuperar contraseña y el reenvío sin sesión", () => {
    setTurnstileToken("tok");
    expect(turnstileHeaders("/auth/login")).toEqual({ "X-Turnstile-Token": "tok" });
    expect(turnstileHeaders("/auth/register")).toEqual({ "X-Turnstile-Token": "tok" });
    expect(turnstileHeaders("/auth/forgot-password")).toEqual({ "X-Turnstile-Token": "tok" });
    expect(turnstileHeaders("/auth/resend-verification")).toEqual({ "X-Turnstile-Token": "tok" });
    // El reenvío de quien ya entró va con la sesión, sin control de robot.
    expect(turnstileHeaders("/auth/me/resend-verification")).toEqual({});
    expect(turnstileHeaders("/auth/reset-password")).toEqual({});
    expect(turnstileHeaders("/shifts/feed")).toEqual({});
    expect(turnstileHeaders("/auth/refresh")).toEqual({});
  });
});
