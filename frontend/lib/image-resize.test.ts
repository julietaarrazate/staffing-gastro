import { afterEach, describe, expect, it, vi } from "vitest";
import { shrinkImage, targetSize } from "./image-resize";

afterEach(() => vi.unstubAllGlobals());

describe("targetSize", () => {
  it("no toca lo que ya entra", () => {
    expect(targetSize(1200, 800)).toEqual({ w: 1200, h: 800 });
    expect(targetSize(1600, 900)).toEqual({ w: 1600, h: 900 });
  });
  it("achica el lado mayor a 1600 y mantiene la proporción", () => {
    expect(targetSize(4000, 3000)).toEqual({ w: 1600, h: 1200 });
    expect(targetSize(3000, 4000)).toEqual({ w: 1200, h: 1600 });
  });
});

describe("shrinkImage", () => {
  const grande = new File([new Uint8Array(5000)], "dni.png", { type: "image/png" });

  it("si el navegador no decodifica el archivo, lo devuelve igual", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("no")));
    expect(await shrinkImage(grande)).toBe(grande);
  });

  it("si ya entra en el tope, lo devuelve igual", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 800, height: 600 }));
    expect(await shrinkImage(grande)).toBe(grande);
  });

  it("achica a JPEG de 1600 px de lado mayor", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({ width: 4000, height: 3000, close: vi.fn() }),
    );
    const drawImage = vi.fn();
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage }),
      toBlob: (cb: (b: Blob) => void, type: string, q: number) => {
        expect(type).toBe("image/jpeg");
        expect(q).toBe(0.85);
        cb(new Blob([new Uint8Array(100)], { type }));
      },
    };
    const orig = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) =>
      tag === "canvas" ? (canvas as unknown as HTMLCanvasElement) : orig(tag),
    );
    const out = await shrinkImage(grande);
    expect(canvas.width).toBe(1600);
    expect(canvas.height).toBe(1200);
    expect(out.type).toBe("image/jpeg");
    expect(out.name).toBe("dni.jpg");
    vi.restoreAllMocks();
  });
});
