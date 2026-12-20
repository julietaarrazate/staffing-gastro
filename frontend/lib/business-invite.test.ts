import { describe, expect, it } from "vitest";
import {
  BUSINESS_INVITE_URL,
  ENCUESTA_URL,
  buildBusinessInviteText,
  buildEncuestaText,
  encuestaWhatsAppHref,
} from "./business-invite";

describe("invitación a un comercio", () => {
  it("lleva al alta con el rol de comercio ya elegido", () => {
    expect(BUSINESS_INVITE_URL).toBe("https://www.oido.com.ar/register?rol=comercio");
  });

  it("incluye el link en el mensaje", () => {
    expect(buildBusinessInviteText()).toContain(BUSINESS_INVITE_URL);
  });
});

describe("invitación a la encuesta", () => {
  it("apunta a /encuesta con el dominio de la app y el origen", () => {
    expect(ENCUESTA_URL).toBe("https://www.oido.com.ar/encuesta?ref=whatsapp");
  });

  it("arma el link de WhatsApp con el mensaje y el link", () => {
    const href = encuestaWhatsAppHref();
    expect(href.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(href.split("text=")[1])).toBe(buildEncuestaText());
    expect(buildEncuestaText()).toContain(ENCUESTA_URL);
  });
});
