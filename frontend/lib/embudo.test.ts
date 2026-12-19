import { describe, expect, it } from "vitest";
import { anchoBarra, etiquetaPaso, resumenPaso, textoPct, TITULO_VERIFICACION } from "@/lib/embudo";

describe("embudo", () => {
  it("dice cada paso en español y no se rompe con una clave nueva", () => {
    expect(etiquetaPaso("workers", "first_shift_confirmed")).toBe("Primer turno confirmado");
    expect(etiquetaPaso("employers", "verified")).toBe("Comercio verificado");
    expect(etiquetaPaso("workers", "identity_submitted")).toBe("Identidad enviada");
    expect(etiquetaPaso("workers", "paso_nuevo")).toBe("paso_nuevo");
  });

  it("la barra es proporcional a las altas y nunca desaparece con gente", () => {
    expect(anchoBarra(10, 10)).toBe(100);
    expect(anchoBarra(5, 10)).toBe(50);
    expect(anchoBarra(1, 1000)).toBe(2);
    expect(anchoBarra(0, 10)).toBe(0);
    expect(anchoBarra(3, 0)).toBe(0);
  });

  it("sin muestra, el porcentaje es una raya y no un cero", () => {
    expect(textoPct(null)).toBe("—");
    expect(textoPct(66.66)).toBe("67 %");
    expect(textoPct(0)).toBe("0 %");
  });

  it("el resumen lee cantidad y porcentajes", () => {
    const paso = { key: "email_confirmed", count: 7, pct_of_previous: 77.7, pct_of_signups: 77.7 };
    expect(resumenPaso("workers", paso, 1)).toBe(
      "Email confirmado: 7, 78 % del paso anterior y 78 % de las altas"
    );
    expect(resumenPaso("workers", { ...paso, key: "signups", count: 9 }, 0)).toBe("Altas: 9");
  });

  it("la verificación se lee sobre el perfil, también en su primera fila", () => {
    const fila = { key: "identity_submitted", count: 5, pct_of_previous: 71.4, pct_of_signups: 55.5 };
    expect(resumenPaso("workers", fila, 0, "verificacion")).toBe(
      "Identidad enviada: 5, 71 % de quienes completaron el perfil y 56 % de las altas"
    );
    expect(TITULO_VERIFICACION.workers).toBe("Verificación (no es requisito para postularse)");
    expect(TITULO_VERIFICACION.employers).toBe("Verificación (no es requisito para publicar)");
  });
});
