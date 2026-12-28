import { describe, expect, it } from "vitest";
import { jobPostingDe, jsonLd, organizacionOido, robotsDelTurno, sitioWebOido } from "./seo";
import type { ShiftPublic } from "./types";

const TURNO: ShiftPublic = {
  id: "11111111-1111-4111-8111-111111111111",
  position: "mozo",
  start_at: "2026-12-05T20:00:00-03:00",
  end_at: "2026-12-06T01:00:00-03:00",
  city: "Palermo",
  pay_amount: "70000",
  currency: "ARS",
  company_name: "Bar Lavalle",
  company_verified: true,
  tips: true,
  meal: false,
  dress_code: null,
  urgent: false,
  published_at: "2026-11-26T15:00:00Z",
};
const URL = "https://www.oido.com.ar/turno/11111111-1111-4111-8111-111111111111";

describe("jobPostingDe", () => {
  it("arma la oferta con lo que Google exige, y quien contrata es el comercio", () => {
    const oferta = jobPostingDe(TURNO, URL)!;
    expect(oferta["@type"]).toBe("JobPosting");
    expect(oferta.title).toBe("Mozo/a");
    expect(oferta.datePosted).toBe(TURNO.published_at);
    expect(oferta.validThrough).toBe(TURNO.start_at);
    expect(oferta.hiringOrganization).toEqual({ "@type": "Organization", name: "Bar Lavalle" });
    expect(JSON.stringify(oferta.hiringOrganization)).not.toContain("Oído");
    expect(oferta.jobLocation).toMatchObject({
      address: { addressLocality: "Palermo", addressCountry: "AR" },
    });
    // 70.000 por 5 horas.
    expect(oferta.baseSalary).toMatchObject({
      currency: "ARS",
      value: { value: 14000, unitText: "HOUR" },
    });
    expect(oferta.url).toBe(URL);
  });

  it("con dirección escrita del local la suma como streetAddress; sin ella, no inventa ninguna", () => {
    const con = jobPostingDe({ ...TURNO, address: "Gorriti 5000" }, URL)!;
    expect(con.jobLocation).toMatchObject({
      address: { streetAddress: "Gorriti 5000", addressLocality: "Palermo", addressCountry: "AR" },
    });
    const sin = jobPostingDe(TURNO, URL)!;
    expect(JSON.stringify(sin.jobLocation)).not.toContain("streetAddress");
  });

  it("un turno reofrecido informa su valor por hora y vale hasta que termina", () => {
    const oferta = jobPostingDe({ ...TURNO, hourly_pay_amount: "15000" }, URL)!;
    expect(oferta.baseSalary).toMatchObject({ value: { value: 15000, unitText: "HOUR" } });
    expect(oferta.validThrough).toBe(TURNO.end_at);
  });

  it("de un comercio sin verificar no le anuncia nada a Google", () => {
    // El nombre lo escribe la cuenta: sin verificar, «Don Julio Parrilla»
    // puede ser de cualquiera.
    expect(jobPostingDe({ ...TURNO, company_verified: false }, URL)).toBeNull();
    const { company_verified: _sinDato, ...viejo } = TURNO;
    expect(jobPostingDe(viejo, URL)).toBeNull();
  });

  it("sin nombre del comercio o sin fecha de publicación no emite nada", () => {
    expect(jobPostingDe({ ...TURNO, company_name: null }, URL)).toBeNull();
    expect(jobPostingDe({ ...TURNO, published_at: null }, URL)).toBeNull();
  });

  it("sin pago válido no inventa un sueldo", () => {
    expect(jobPostingDe({ ...TURNO, pay_amount: "" }, URL)).not.toHaveProperty("baseSalary");
    expect(jobPostingDe({ ...TURNO, pay_amount: "0" }, URL)).not.toHaveProperty("baseSalary");
    // Un valor por hora inválido no sale como 0 ni como null.
    for (const malo of ["0", "abc", "-5"]) {
      const oferta = jobPostingDe({ ...TURNO, pay_amount: "", hourly_pay_amount: malo }, URL)!;
      expect(oferta).not.toHaveProperty("baseSalary");
    }
  });

  it("Oído no aparece en ninguna parte de la oferta: no es quien contrata ni quien la emite", () => {
    expect(JSON.stringify(jobPostingDe(TURNO, URL))).not.toContain("Oído");
  });
});

describe("jsonLd", () => {
  it("un nombre con </script> no puede cerrar el bloque", () => {
    const texto = jsonLd({ name: "Bar </script><script>alert(1)</script>" });
    expect(texto).not.toContain("</script>");
    expect(JSON.parse(texto).name).toBe("Bar </script><script>alert(1)</script>");
  });
});

describe("datos estructurados de la portada", () => {
  it("WebSite y Organization dicen que Oído es un nexo, no agencia ni empleador", () => {
    for (const datos of [sitioWebOido(), organizacionOido()]) {
      const texto = String(datos.description);
      expect(texto).toContain("nexo tecnológico");
      expect(texto).toContain("no es una agencia de empleo ni el empleador");
    }
    expect(sitioWebOido()).toMatchObject({ "@type": "WebSite", url: "https://www.oido.com.ar", inLanguage: "es-AR" });
    expect(organizacionOido()).toMatchObject({ "@type": "Organization", name: "Oído" });
    // «oído» también es el órgano: los nombres de las redes y del dominio
    // ayudan a distinguir la marca.
    for (const datos of [sitioWebOido(), organizacionOido()]) {
      expect(datos.alternateName).toEqual(["Oído app", "oidoapp", "oido.com.ar"]);
    }
  });

  it("no inventa teléfono, dirección ni redes", () => {
    const org = organizacionOido();
    for (const clave of ["telephone", "address", "email", "contactPoint"]) expect(org).not.toHaveProperty(clave);
    expect(org.sameAs).toEqual([
      "https://www.instagram.com/oidoapp/",
      "https://www.tiktok.com/@oidoapp",
      "https://x.com/oidoapp",
      "https://www.linkedin.com/company/oidoapp/",
    ]);
    expect(JSON.stringify(sitioWebOido())).not.toMatch(/employmentAgency|EmploymentAgency/);
    expect(JSON.stringify(org)).not.toMatch(/employmentAgency|EmploymentAgency/);
  });
});

describe("robotsDelTurno", () => {
  it("la página de un comercio sin verificar no se indexa; la de uno verificado, sí", () => {
    expect(robotsDelTurno({ ...TURNO, company_verified: false })).toEqual({ index: false });
    const { company_verified: _sinDato, ...viejo } = TURNO;
    expect(robotsDelTurno(viejo)).toEqual({ index: false });
    expect(robotsDelTurno(TURNO)).toBeUndefined();
  });
});
