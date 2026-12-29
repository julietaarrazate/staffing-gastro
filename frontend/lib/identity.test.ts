import { describe, expect, it } from "vitest";
import { evidenceLinkPath, isLinkStale, plazoDeRevision, REVISION_DEMORADA, type ClaimSummary } from "./identity";

describe("links de evidencias privadas (ADR-0021)", () => {
  it("arma la ruta del link por id de evidencia", () => {
    expect(evidenceLinkPath("ev-1")).toBe("/identity/evidences/ev-1/link");
  });

  it("un link con más de 30 segundos por delante sigue sirviendo", () => {
    const now = Date.parse("2026-10-23T12:00:00Z");
    expect(isLinkStale({ url: "https://x", expires_at: "2026-10-23T12:04:00Z" }, now)).toBe(
      false
    );
  });

  it("un link vencido o por vencer se pide de nuevo", () => {
    const now = Date.parse("2026-10-23T12:00:00Z");
    expect(isLinkStale({ url: "https://x", expires_at: "2026-10-23T12:00:20Z" }, now)).toBe(true);
    expect(isLinkStale({ url: "https://x", expires_at: "2026-10-23T11:59:00Z" }, now)).toBe(true);
  });

  it("una evidencia vieja todavía pública (sin vencimiento) no se vuelve a pedir", () => {
    expect(isLinkStale({ url: "https://x", expires_at: null })).toBe(false);
  });
});

describe("plazo de revisión", () => {
  const PLAZO = "La revisión tarda hasta 48 horas hábiles (de lunes a viernes).";
  const claim = (status: ClaimSummary["status"], review_overdue?: boolean): ClaimSummary => ({
    claim_type: "documento_verificado",
    status,
    confidence: null,
    decided_at: null,
    rejection_reason: null,
    review_overdue,
  });

  it("antes de enviar y dentro del plazo se dice el plazo", () => {
    expect(plazoDeRevision()).toBe(PLAZO);
    expect(plazoDeRevision(null, claim("pendiente", false))).toBe(PLAZO);
    // Un servidor de antes del 2026-12-29 no manda el dato.
    expect(plazoDeRevision(null, claim("pendiente"))).toBe(PLAZO);
  });

  it("en revisión y pasado el plazo se avisa la demora, sin prometer otra fecha", () => {
    expect(plazoDeRevision(null, claim("pendiente", true))).toBe(REVISION_DEMORADA);
    expect(REVISION_DEMORADA).not.toMatch(/\d/);
  });

  it("una revisión ya decidida nunca figura demorada", () => {
    expect(plazoDeRevision(null, claim("rechazada", true))).toBe(PLAZO);
    expect(plazoDeRevision(null, claim("verificada", true))).toBe(PLAZO);
  });
});
