import { describe, expect, it } from "vitest";
import { partesDeLaSugerencia, sugerenciaDeMail } from "@/lib/mail-mal-escrito";

describe("sugerenciaDeMail", () => {
  it.each([
    ["ana.mozo@gmial.com", "ana.mozo@gmail.com"],
    ["ana.mozo@gmai.com", "ana.mozo@gmail.com"],
    ["ana.mozo@gmail.con", "ana.mozo@gmail.com"],
    ["ana@hotmial.com", "ana@hotmail.com"],
    ["ana@hotmal.com", "ana@hotmail.com"],
    ["ana@yaho.com", "ana@yahoo.com"],
    ["ana@outlok.com", "ana@outlook.com"],
    ["ana@yaho.com.ar", "ana@yahoo.com.ar"],
  ])("%s → %s", (escrito, sugerido) => {
    expect(sugerenciaDeMail(escrito)).toBe(sugerido);
  });

  it("no toca la parte de antes de la arroba y no le importan las mayúsculas del dominio", () => {
    expect(sugerenciaDeMail("  Ana.Mozo@GMIAL.COM ")).toBe("Ana.Mozo@gmail.com");
  });

  it.each([
    "ana.mozo@gmail.com",
    "ana@hotmail.com",
    "ana@yahoo.com.ar",
    "ana@mirestaurante.com.ar",
    "ana@fibertel.com.ar",
    // Un dominio raro que no está en la lista no se discute.
    "ana@gmeil.net",
  ])("no sugiere nada para %s", (escrito) => {
    expect(sugerenciaDeMail(escrito)).toBeNull();
  });

  it.each(["", "ana", "ana@", "@gmial.com", "gmial.com"])(
    "no sugiere nada si todavía no es una dirección: «%s»",
    (escrito) => {
      expect(sugerenciaDeMail(escrito)).toBeNull();
    }
  );

  it("separa la sugerencia para resaltar el dominio", () => {
    expect(partesDeLaSugerencia("ana.mozo@gmail.com")).toEqual({
      antes: "ana.mozo@",
      dominio: "gmail.com",
    });
  });
});
