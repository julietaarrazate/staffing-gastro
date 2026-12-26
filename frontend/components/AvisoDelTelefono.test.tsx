import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import AvisoDelTelefono, { ABRIR_AVISO, destinoDelAviso } from "./AvisoDelTelefono";
import { useAlgoSinEnviar } from "@/lib/sin-enviar";

const push = vi.fn();
const emitLiveRefresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/live-refresh", () => ({ emitLiveRefresh: () => emitLiveRefresh() }));

/** El canal por el que le habla el service worker, y lo que la página le contesta. */
const canal = new EventTarget();
function llegaElAviso(url: unknown) {
  const respuesta = vi.fn();
  const puerto = { postMessage: respuesta } as unknown as MessagePort;
  const evento = new MessageEvent("message", { data: { type: ABRIR_AVISO, url } });
  Object.defineProperty(evento, "ports", { value: [puerto] });
  act(() => {
    canal.dispatchEvent(evento);
  });
  return respuesta;
}

describe("destinoDelAviso", () => {
  const origen = "https://www.oido.com.ar";
  it("deja pasar las pantallas de la app, con su consulta", () => {
    expect(destinoDelAviso("/my-shifts?turno=t1#detalle", origen)).toBe("/my-shifts?turno=t1#detalle");
    expect(destinoDelAviso(`${origen}/chats/s1`, origen)).toBe("/chats/s1");
  });
  it("no abre nada de otro origen ni algo que no es una dirección", () => {
    expect(destinoDelAviso("https://otro.example/x", origen)).toBeNull();
    expect(destinoDelAviso("//otro.example/x", origen)).toBeNull();
    expect(destinoDelAviso("", origen)).toBeNull();
    expect(destinoDelAviso(undefined, origen)).toBeNull();
  });
});

describe("AvisoDelTelefono", () => {
  beforeEach(() => {
    push.mockReset();
    emitLiveRefresh.mockReset();
    Object.defineProperty(navigator, "serviceWorker", { value: canal, configurable: true });
    window.history.replaceState(null, "", "/chats/s1");
  });
  afterEach(() => {
    // Antes de sacar el canal: al desmontarse, cada pantalla se da de baja de él.
    cleanup();
    Reflect.deleteProperty(navigator, "serviceWorker");
  });

  it("sin nada escrito, va a la pantalla del aviso sin recargar y le contesta al service worker", () => {
    render(<AvisoDelTelefono />);
    const respuesta = llegaElAviso("/my-shifts?turno=t1");
    expect(respuesta).toHaveBeenCalledExactlyOnceWith({ ok: true });
    expect(push).toHaveBeenCalledExactlyOnceWith("/my-shifts?turno=t1");
    expect(emitLiveRefresh).not.toHaveBeenCalled();
  });

  it("si el aviso habla de la pantalla en la que ya está, la pone al día", () => {
    render(<AvisoDelTelefono />);
    llegaElAviso("/chats/s1");
    expect(push).toHaveBeenCalledExactlyOnceWith("/chats/s1");
    expect(emitLiveRefresh).toHaveBeenCalledOnce();
  });

  it("con algo escrito pregunta antes de salir: «Quedarme acá» no navega", async () => {
    renderHook(() => useAlgoSinEnviar(true));
    render(<AvisoDelTelefono />);
    const respuesta = llegaElAviso("/my-shifts");
    // Se hace cargo igual: si no, el service worker recarga la página.
    expect(respuesta).toHaveBeenCalledExactlyOnceWith({ ok: true });
    expect(push).not.toHaveBeenCalled();
    expect(await screen.findByText("Tenés algo escrito sin enviar")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Quedarme acá" }));
    expect(push).not.toHaveBeenCalled();
  });

  it("con algo escrito, «Abrir el aviso» sí navega", async () => {
    renderHook(() => useAlgoSinEnviar(true));
    render(<AvisoDelTelefono />);
    llegaElAviso("/my-shifts");
    await userEvent.click(await screen.findByRole("button", { name: "Abrir el aviso" }));
    expect(push).toHaveBeenCalledExactlyOnceWith("/my-shifts");
  });

  it("con algo escrito, un aviso de esta misma pantalla no pregunta: no hay nada que perder", () => {
    renderHook(() => useAlgoSinEnviar(true));
    render(<AvisoDelTelefono />);
    llegaElAviso("/chats/s1");
    expect(push).toHaveBeenCalledExactlyOnceWith("/chats/s1");
  });

  it("un destino de otro origen no se abre acá: le dice al service worker que no", () => {
    render(<AvisoDelTelefono />);
    const respuesta = llegaElAviso("https://otro.example/x");
    expect(respuesta).toHaveBeenCalledExactlyOnceWith({ ok: false });
    expect(push).not.toHaveBeenCalled();
  });
});
