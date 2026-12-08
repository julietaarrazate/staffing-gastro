# Dependencias del frontend sin vulnerabilidades conocidas

**Pedido:** Julieta, 2026-12-04: el control de dependencias (workflow Security) quedó en rojo por un aviso nuevo en `ws`; pidió actualizar y arreglar todas las vulnerabilidades.

**Qué cambió:** nada visible para quien usa la app. En `frontend/package.json`:
- `wrangler` ^4.150 → ^4.171 (arregla `ws`, GHSA-37g9-w4hg-h9qr, que llegaba por `miniflare`; eran los 3 avisos altos).
- `@opennextjs/cloudflare` 1.20.13 → 1.20.20 (arregla `glob` y `minimatch`).
- `@sentry/nextjs` ^11.8 → ^11.23 (deja de traer el `glob` viejo).
- Override `terser` ^5.51.4 (GHSA-6jpm-p5cq-9q44; `@opennextjs/aws` y `vite` todavía piden una versión anterior). Se sacó el override de `glob` para `@node-minify/core`, que ya no está en el árbol.
- `.github/scripts/npm-audit.mjs` y `docs/reference/SECURITY.md`: se sacó la excepción de picomatch (GHSA-fc5q-39xc-vjpf), que ya no aparece.
- `frontend/scripts/patch-opennext.mjs` y `docs/reference/DEPLOY.md`: OpenNext 1.20.20 ya empaqueta `server/preview-props.json` por su cuenta (lo encontró la revisión independiente), así que el parche quedó redundante. Se deja: no rompe nada y sacarlo pide probar un build real.

Resultado: `npm audit` da 0 vulnerabilidades (antes 13: 3 altas, 10 moderadas).

**Por qué así:** todas las subas son menores o de parche, sin cambio de versión mayor. Para `terser` se usó override porque no hay versión de OpenNext que lo traiga corregido.

**Queda abierto:** borrar `frontend/scripts/patch-opennext.mjs` (y su `postinstall`) probando antes un build y un deploy reales sin el parche.
