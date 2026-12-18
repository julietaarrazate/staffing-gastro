# Dependencias del frontend al día, y las pruebas unitarias siguen en el celular (#883)

**Pedido:** Abril (2026-12-18): mergear las actualizaciones de Dependabot y ver por qué fallaba
la del frontend.

**Qué cambió:** las 10 actualizaciones del grupo del frontend (Sentry, lucide, MapLibre, OpenNext
para Cloudflare, Playwright, jsdom y tipos). jsdom 31.3 trae `window.matchMedia`, que contesta como
una pantalla de 1024 px: siete pruebas unitarias (`ShiftDetail`, `PerfilTrabajador`) dejaban de
encontrar lo que sólo se dibuja en el celular. `frontend/vitest.setup.ts` lo saca, así las pruebas
siguen siendo del celular como con jsdom 31.0. La app no cambia.

**Por qué así:** fijar un ancho de celular habría sido otra forma, pero sacar `matchMedia` deja
las pruebas exactamente como estaban y cada prueba que necesita otra pantalla ya la define.
