import { describe, expect, it } from "vitest";
import { conLoQueLlego, llegadosDesde } from "./chat-al-dia";
import type { ChatMessage } from "./types";

const m = (id: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  shift_id: "s1",
  sender_user_id: "user-2",
  body: id,
  read: false,
  created_at: "2026-12-26T12:00:00Z",
  ...extra,
});
const ids = (lista: ChatMessage[]) => lista.map((x) => x.id);

describe("conLoQueLlego", () => {
  it("sin nada recién llegado, queda la lista del servidor", () => {
    const delServidor = [m("a"), m("b")];
    expect(conLoQueLlego(delServidor, [m("a")], new Set())).toEqual(delServidor);
  });

  it("un mensaje que llegó en vivo mientras viajaba la respuesta sigue en pantalla, al final", () => {
    expect(ids(conLoQueLlego([m("a"), m("b")], [m("a"), m("b"), m("c")], new Set(["c"])))).toEqual(["a", "b", "c"]);
  });

  it("si el servidor ya lo trae, no se repite", () => {
    expect(ids(conLoQueLlego([m("a"), m("c")], [m("a"), m("c")], new Set(["c"])))).toEqual(["a", "c"]);
  });

  it("si la lista es de otro hilo (el comercio eligió a otra persona), lo anterior no queda debajo", () => {
    // Lo que había en pantalla era la charla con la persona anterior: no
    // viene en la lista y no llegó recién por el canal.
    const conLaAnterior = [m("a1", { sender_user_id: "ana" }), m("a2", { sender_user_id: "yo" })];
    expect(ids(conLoQueLlego([], conLaAnterior, new Set()))).toEqual([]);
    expect(ids(conLoQueLlego([m("b1", { sender_user_id: "beto" })], conLaAnterior, new Set()))).toEqual(["b1"]);
  });

  it("lo que ya se supo leído no vuelve a figurar sin leer", () => {
    const lista = conLoQueLlego([m("a"), m("b")], [m("a", { read: true }), m("b")], new Set());
    expect(lista.map((x) => x.read)).toEqual([true, false]);
  });

  it("lo que el servidor trae leído queda leído", () => {
    expect(conLoQueLlego([m("a", { read: true })], [m("a")], new Set())[0].read).toBe(true);
  });
});

describe("llegadosDesde", () => {
  it("devuelve lo que llegó desde ese momento y olvida lo anterior", () => {
    const llegadas = new Map([["viejo", 100], ["justo", 500], ["nuevo", 900]]);
    expect([...llegadosDesde(llegadas, 500)]).toEqual(["justo", "nuevo"]);
    expect([...llegadas.keys()]).toEqual(["justo", "nuevo"]);
  });
});
