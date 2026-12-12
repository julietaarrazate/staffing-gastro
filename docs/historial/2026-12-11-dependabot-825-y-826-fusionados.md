# Dependabot: #825 y #826 comprobados y fusionados

**Pedido:** cerrar los PR de Dependabot de la lista de pendientes de
seguridad (Julieta, 2026-12-11).

**Qué se encontró:** con la regla del #822 en `main`, Dependabot abrió solo
los dos PR agrupados que se esperaban: #825 (backend, 10 actualizaciones,
`sentry-sdk` 2.77.0) y #826 (frontend, 15, sin `motion` 15). Pedirle «Check
for updates» desde GitHub no sumó nada más. El intento de Dependabot de
poner al día el #825 falló con un error suyo; no hizo falta, porque lo que
entró a `main` después de su base no toca el backend.

**Qué se comprobó antes de fusionar:**

- **#825:** con las versiones del PR instaladas, `setup_sentry` con un DSN
  de prueba deja el cliente activo, con `send_default_pii` en falso y el
  filtro `scrub_sentry_event` puesto. pytest y Seguridad en verde en GitHub.
- **#826:** `e2e/aviso-no-tapa-botones.spec.ts` tres veces seguidas, 18 de
  18. En GitHub, typecheck, lint, pruebas unitarias, build, E2E completo y
  Seguridad en verde. Trae dos saltos a tener presentes:
  `@testing-library/jest-dom` 8 y `next` 16.5.

**Qué cambió:** se fusionaron los dos con squash (commits `8b64eaa` y
`59976e1`). El #826 se fusionó después del #825 sin corrida nueva, porque
uno toca sólo `backend/` y el otro sólo `frontend/`.

**Queda abierto** (ya anotado en el tablero): pasar a Sentry 3 y a
`motion` 15, cada uno como tarea aparte.
