import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import "@testing-library/jest-dom/vitest";

// RTL no trae auto-cleanup para Vitest en esta versión (sí lo hace para
// Jest, vía detección de `afterEach` global) — sin esto, el DOM de un test
// de componente queda montado para el siguiente y `getByRole` empieza a
// encontrar duplicados.
afterEach(() => {
  cleanup();
});

// Desde jsdom 31.3 hay `window.matchMedia` y contesta como una pantalla de
// 1024 px: los componentes que eligen el diseño por ancho (celular o compu)
// dibujarían el de la compu. Las pruebas unitarias son del celular, como
// eran con jsdom 31.0 (sin `matchMedia`); la que necesite otra pantalla la
// define ella misma.
// (Las pruebas que corren en Node, sin `window`, no lo necesitan.)
if (typeof window !== "undefined") delete (window as { matchMedia?: unknown }).matchMedia;
