import { describe, expect, it } from "vitest";
import {
  cuerpoDeLaBaja,
  loQuePasaConLaBaja,
  nombreDelArchivoDeDatos,
  puedeConfirmarLaBaja,
} from "./mis-datos";

describe("confirmar la baja", () => {
  it("con contraseña alcanza con haber escrito algo", () => {
    expect(puedeConfirmarLaBaja("contrasena", "")).toBe(false);
    expect(puedeConfirmarLaBaja("contrasena", " ")).toBe(true);
    expect(puedeConfirmarLaBaja("contrasena", "mi clave")).toBe(true);
  });

  it("sin contraseña hay que escribir ELIMINAR, en mayúsculas o no", () => {
    expect(puedeConfirmarLaBaja("palabra", "")).toBe(false);
    expect(puedeConfirmarLaBaja("palabra", "ELIMINA")).toBe(false);
    expect(puedeConfirmarLaBaja("palabra", "borrar")).toBe(false);
    expect(puedeConfirmarLaBaja("palabra", "ELIMINAR")).toBe(true);
    expect(puedeConfirmarLaBaja("palabra", " eliminar ")).toBe(true);
  });

  it("manda la contraseña tal cual y la palabra sin espacios de más", () => {
    expect(cuerpoDeLaBaja("contrasena", " clave con espacios ")).toEqual({
      password: " clave con espacios ",
    });
    expect(cuerpoDeLaBaja("palabra", " ELIMINAR ")).toEqual({ confirmacion: "ELIMINAR" });
  });
});

describe("el archivo de la descarga", () => {
  it("lleva la fecha del día con dos cifras", () => {
    expect(nombreDelArchivoDeDatos(new Date(2026, 0, 5))).toBe("oido-mis-datos-2026-01-05.json");
    expect(nombreDelArchivoDeDatos(new Date(2026, 11, 19))).toBe("oido-mis-datos-2026-12-19.json");
  });
});

describe("lo que se le explica antes de confirmar", () => {
  it("al comercio le habla de su comercio y a quien trabaja de su perfil", () => {
    expect(loQuePasaConLaBaja("employer").seBorra).toMatch(/tu comercio/);
    expect(loQuePasaConLaBaja("worker").seBorra).toMatch(/tu CV/);
  });

  it("a los dos les dice que la historia compartida queda sin su nombre", () => {
    for (const rol of ["employer", "worker"]) {
      expect(loQuePasaConLaBaja(rol).queda).toMatch(/«Cuenta eliminada»/);
    }
  });
});
