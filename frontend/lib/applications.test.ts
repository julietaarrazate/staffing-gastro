import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import { setPerfilFaltanteHandler } from "@/lib/perfil-faltante";
import type { ApplicationStatus, UnassignedReason } from "@/lib/types";
import {
  appliedShiftIds,
  enviarPostulacion,
  esPuedoIrYaRequerido,
  falloDePostulacion,
  postulacionEnviada,
  unassignedShiftIds,
} from "./applications";

const post = vi.fn();
const get = vi.fn();
const getFresco = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: {
    post: (...a: unknown[]) => post(...a),
    get: (...a: unknown[]) => get(...a),
    getFresco: (...a: unknown[]) => getFresco(...a),
  },
}));

function application(shift_id: string, status: ApplicationStatus, motivo?: UnassignedReason) {
  return { shift_id, status, motivo };
}

describe("appliedShiftIds", () => {
  it("cuenta como postulado mientras la postulación está pendiente o aceptada", () => {
    const ids = appliedShiftIds([application("turno-1", "pendiente"), application("turno-2", "aceptada")]);
    expect([...ids].sort()).toEqual(["turno-1", "turno-2"]);
  });

  it("una postulación retirada ya no cuenta: el turno vuelve a ofrecerse", () => {
    const ids = appliedShiftIds([application("turno-1", "retirada"), application("turno-2", "pendiente")]);
    expect(ids.has("turno-1")).toBe(false);
    expect(ids.has("turno-2")).toBe(true);
  });

  it("una postulación rechazada tampoco cuenta como estar postulado", () => {
    expect(appliedShiftIds([application("turno-1", "rechazada")]).has("turno-1")).toBe(false);
  });

  it("quien tuvo el turno y lo dejó no puede postularse otra vez: el turno no se le ofrece", () => {
    const apps = [application("turno-1", "desasignada"), application("turno-2", "pendiente")];
    expect(appliedShiftIds(apps).has("turno-1")).toBe(true);
    expect([...unassignedShiftIds(apps)]).toEqual(["turno-1"]);
  });

  it("a quien se le pasó el plazo para confirmar se le vuelve a ofrecer (ADR-0053)", () => {
    const vencida = [application("turno-1", "desasignada", "sin_respuesta")];
    expect(appliedShiftIds(vencida).has("turno-1")).toBe(false);
    expect(unassignedShiftIds(vencida).has("turno-1")).toBe(false);
    // Rechazar, cancelar, faltar o que el comercio elija a otra persona no: decide el comercio.
    for (const motivo of ["rechazo", "cancelacion", "ausencia", "cambio"] as const) {
      const apps = [application("turno-1", "desasignada", motivo)];
      expect(appliedShiftIds(apps).has("turno-1")).toBe(true);
      expect(unassignedShiftIds(apps).has("turno-1")).toBe(true);
    }
  });

  it("sin postulaciones no hay turnos postulados", () => {
    expect(appliedShiftIds([]).size).toBe(0);
  });
});

describe("enviarPostulacion (carril urgente, ADR-0034)", () => {
  const requerido = () => new ApiError(409, "Este turno empieza pronto: confirmá que podés ir.", "puedo_ir_ya_requerido");
  const visto = { start_at: "2026-11-27T20:00:00-03:00", end_at: "2026-11-28T02:00:00-03:00", pay_amount: "70000.00" };
  const turno = { id: "t1", ...visto };
  beforeEach(() => {
    post.mockReset();
    getFresco.mockReset();
  });

  it("con apply_commits manda el reconocimiento y lo que se veía; sin él, sin cuerpo", async () => {
    post.mockResolvedValue({ se_ofrecio_para_ya: true });
    const confirmar = vi.fn();
    const r = await enviarPostulacion({ token: "tok", shift: { ...turno, apply_commits: true }, key: "k", confirmar });
    expect(r).toEqual({ ofrecido: true });
    expect(post).toHaveBeenLastCalledWith("/applications/shifts/t1", { puedo_ir_ya: true, visto }, "tok", undefined, "k");
    await enviarPostulacion({ token: "tok", shift: { ...turno, apply_commits: false }, key: "k", confirmar });
    expect(post).toHaveBeenLastCalledWith("/applications/shifts/t1", undefined, "tok", undefined, "k");
    expect(confirmar).not.toHaveBeenCalled();
  });

  it("pantalla vieja: el 409 con código abre la pregunta y reintenta con el reconocimiento", async () => {
    post.mockRejectedValueOnce(requerido()).mockResolvedValueOnce({ se_ofrecio_para_ya: true });
    const confirmar = vi.fn().mockResolvedValue(true);
    const ok = await enviarPostulacion({ token: "tok", shift: { ...turno, apply_commits: false }, key: "k", confirmar });
    expect(ok).toEqual({ ofrecido: true });
    expect(confirmar).toHaveBeenCalledWith(expect.objectContaining({ id: "t1", apply_commits: true }));
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenLastCalledWith("/applications/shifts/t1", { puedo_ir_ya: true, visto }, "tok", undefined, "k");
  });

  describe("si el comercio cambió el turno mientras la persona decidía", () => {
    const cambio = () => new ApiError(409, "El local cambió este turno mientras lo mirabas.", "turno_cambio");
    const ahora = { start_at: "2026-11-27T18:00:00-03:00", end_at: "2026-11-28T04:00:00-03:00", pay_amount: "70000.00" };
    const puedoIr = (confirmar: () => Promise<boolean>) =>
      enviarPostulacion({ token: "tok", shift: { ...turno, apply_commits: true }, key: "k", confirmar });

    it("relee el turno, vuelve a preguntar con lo nuevo y recién ahí la ofrece", async () => {
      post.mockRejectedValueOnce(cambio()).mockResolvedValueOnce({ se_ofrecio_para_ya: true });
      getFresco.mockResolvedValueOnce({ id: "t1", position: "mozo", apply_commits: true, ...ahora });
      const confirmar = vi.fn().mockResolvedValue(true);
      expect(await puedoIr(confirmar)).toEqual({ ofrecido: true });
      expect(getFresco).toHaveBeenCalledExactlyOnceWith("/shifts/t1", "tok");
      expect(confirmar).toHaveBeenCalledExactlyOnceWith({ ...ahora, apply_commits: true, cambio: true });
      expect(post).toHaveBeenLastCalledWith("/applications/shifts/t1", { puedo_ir_ya: true, visto: ahora }, "tok", undefined, "k");
    });

    it("corrido a más de 6 horas ya no es «ir ya»: la postula sin comprometerla", async () => {
      post.mockRejectedValueOnce(cambio()).mockResolvedValueOnce({ se_ofrecio_para_ya: false });
      getFresco.mockResolvedValueOnce({ id: "t1", apply_commits: false, ...ahora });
      const confirmar = vi.fn().mockResolvedValue(true);
      expect(await puedoIr(confirmar)).toEqual({ ofrecido: false });
      expect(confirmar).toHaveBeenCalledExactlyOnceWith({ ...ahora, apply_commits: false, cambio: true });
      expect(post).toHaveBeenLastCalledWith("/applications/shifts/t1", undefined, "tok", undefined, "k");
    });

    it("si mientras decide vuelve a faltar poco, la pregunta que compromete muestra lo nuevo", async () => {
      post
        .mockRejectedValueOnce(cambio())
        .mockRejectedValueOnce(requerido())
        .mockResolvedValueOnce({ se_ofrecio_para_ya: true });
      getFresco.mockResolvedValueOnce({ id: "t1", apply_commits: false, ...ahora });
      const confirmar = vi.fn().mockResolvedValue(true);
      expect(await puedoIr(confirmar)).toEqual({ ofrecido: true });
      expect(confirmar).toHaveBeenLastCalledWith(expect.objectContaining({ ...ahora, apply_commits: true }));
      expect(post).toHaveBeenLastCalledWith("/applications/shifts/t1", { puedo_ir_ya: true, visto: ahora }, "tok", undefined, "k");
    });

    it("«Ahora no» a lo nuevo no la compromete", async () => {
      post.mockRejectedValueOnce(cambio());
      getFresco.mockResolvedValueOnce(ahora);
      expect(await puedoIr(vi.fn().mockResolvedValue(false))).toBeNull();
      expect(post).toHaveBeenCalledTimes(1);
    });

    it("si no se puede releer, el error llega a la pantalla y no la ofrece", async () => {
      const sinRed = new ApiError(503, "Probá de nuevo");
      post.mockRejectedValueOnce(cambio());
      getFresco.mockRejectedValueOnce(sinRed);
      await expect(puedoIr(vi.fn())).rejects.toBe(sinRed);
      expect(post).toHaveBeenCalledTimes(1);
    });
  });

  it("«Te ofreciste» es lo que guardó el servidor, no lo que mandó la pantalla", async () => {
    // Mandó el reconocimiento pero el servidor lo guardó en falso (el turno ya no estaba en la ventana).
    post.mockResolvedValue({ se_ofrecio_para_ya: false });
    const r = await enviarPostulacion({ token: "tok", shift: { ...turno, apply_commits: true }, key: "k", confirmar: vi.fn() });
    expect(r).toEqual({ ofrecido: false });
  });

  it("«Ahora no» después del 409 no reintenta", async () => {
    post.mockRejectedValueOnce(requerido());
    const ok = await enviarPostulacion({
      token: "tok",
      shift: { ...turno, apply_commits: false },
      key: "k",
      confirmar: vi.fn().mockResolvedValue(false),
    });
    expect(ok).toBeNull();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("cualquier otro error se propaga, y un 409 común no es el del carril urgente", async () => {
    const otro = new ApiError(409, "Ya te postulaste a este turno");
    expect(esPuedoIrYaRequerido(otro)).toBe(false);
    expect(esPuedoIrYaRequerido(requerido())).toBe(true);
    post.mockRejectedValueOnce(otro);
    await expect(
      enviarPostulacion({ token: "tok", shift: { ...turno, apply_commits: false }, key: "k", confirmar: vi.fn() })
    ).rejects.toBe(otro);
  });

  it("sin perfil no es un error: se abre el aviso para completarlo; con perfil, el 400 se propaga", async () => {
    const aviso = vi.fn();
    setPerfilFaltanteHandler(aviso);
    const falla = new ApiError(400, "Primero creá tu perfil de trabajador");
    const postularse = () =>
      enviarPostulacion({ token: "tok", shift: { ...turno, apply_commits: false }, key: "k", confirmar: vi.fn() });
    post.mockRejectedValueOnce(falla).mockRejectedValueOnce(falla);
    get.mockRejectedValueOnce(new ApiError(404, "Todavía no creaste tu perfil de trabajador"));
    expect(await postularse()).toBeNull();
    expect(aviso).toHaveBeenCalledExactlyOnceWith("/turno/t1");
    get.mockResolvedValueOnce({ id: "p1" });
    await expect(postularse()).rejects.toBe(falla);
    expect(aviso).toHaveBeenCalledTimes(1);
    setPerfilFaltanteHandler(null);
  });
});

describe("postulacionEnviada", () => {
  it("dice a qué local fue y qué pasa ahora", () => {
    expect(postulacionEnviada("Bar Palermo Soho")).toBe(
      "Postulación enviada a Bar Palermo Soho. Te avisamos apenas responda."
    );
  });

  it("sin nombre del local no deja un hueco", () => {
    expect(postulacionEnviada(null)).toBe("Postulación enviada. Te avisamos apenas el local responda.");
    expect(postulacionEnviada("")).toBe("Postulación enviada. Te avisamos apenas el local responda.");
  });
});

describe("falloDePostulacion", () => {
  it("ya postulado: el turno deja de ofrecerse y se dice lo que dijo el servidor", () => {
    expect(falloDePostulacion(new ApiError(409, "Ya te postulaste a este turno", "ya_postulado"))).toEqual({
      tipo: "ya_estaba",
      tuvoElTurno: false,
      mensaje: "Ya te postulaste a este turno",
    });
  });

  it("ya tuvo el turno y lo dejó: no es «ya te postulaste»", () => {
    const fallo = falloDePostulacion(new ApiError(409, "Ya tuviste este turno asignado. Si el comercio te vuelve a elegir, te avisamos.", "ya_tuvo_el_turno"));
    expect(fallo).toMatchObject({ tipo: "ya_estaba", tuvoElTurno: true });
  });

  it("un reintento que alcanza al primer pedido todavía en curso no es una postulación hecha", () => {
    expect(falloDePostulacion(new ApiError(409, "Esta operación ya está en curso, reintentá en unos segundos"))).toEqual({
      tipo: "error",
      mensaje: "Esta operación ya está en curso, reintentá en unos segundos",
    });
  });

  it("el turno ya empezó: es un error, y se avisa que deje de ofrecerse", () => {
    const fallo = falloDePostulacion(
      new ApiError(409, "Este turno ya empezó: ya no se puede postular.", "turno_ya_empezo"),
    );
    expect(fallo).toEqual({
      tipo: "error",
      mensaje: "Este turno ya empezó: ya no se puede postular.",
      yaNoSeOfrece: true,
    });
  });

  it("un 409 con otro código tampoco lo es", () => {
    expect(falloDePostulacion(new ApiError(409, "El turno cambió.", "turno_cambio")).tipo).toBe("error");
  });

  it("con un servidor anterior a los códigos se guía por el texto", () => {
    expect(falloDePostulacion(new ApiError(409, "Ya te postulaste a este turno"))).toMatchObject({ tipo: "ya_estaba", tuvoElTurno: false });
    expect(falloDePostulacion(new ApiError(409, "Ya tuviste este turno asignado. Si el comercio te vuelve a elegir, te avisamos."))).toMatchObject({
      tipo: "ya_estaba",
      tuvoElTurno: true,
    });
  });

  it("falta confirmar el mail: el aviso ya se abrió, no hay nada más que decir", () => {
    expect(falloDePostulacion(new ApiError(403, "Confirmá tu mail", "email_not_confirmed"))).toEqual({ tipo: "avisado" });
  });

  it("cualquier otro error lleva el motivo del servidor; sin servidor, dice qué acción falló", () => {
    expect(falloDePostulacion(new ApiError(404, "Este turno ya no está disponible"))).toEqual({
      tipo: "error",
      mensaje: "Este turno ya no está disponible",
    });
    expect(falloDePostulacion(new Error("boom"))).toEqual({ tipo: "error", mensaje: "No se pudo enviar tu postulación" });
  });
});
