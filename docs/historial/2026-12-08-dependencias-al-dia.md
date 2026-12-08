# Dependencias al día (Dependabot #686–#695)

**Pedido:** Julieta, 2026-12-08: juntar en una sola rama las actualizaciones pendientes de Dependabot, más el PR #782 (dependencias sin vulnerabilidades), y probarlas.

**Qué cambió:** nada visible para quien usa la app. Sólo versiones.
- Backend (`backend/requirements.txt`): pydantic-settings 2.16.1 → 2.16.3, pytest 9.1.1 → 9.2.0, pytest-asyncio 1.4.1 → 1.5.0, sentry-sdk 2.73.0 → 2.75.0, python-multipart 0.0.32 → 0.0.34.
- Frontend (`frontend/package.json`): vitest ^5.0.2 → ^5.1.0, @testing-library/user-event ^14.6.3 → ^14.6.12, @tailwindcss/postcss ^4 → ^4.3.5, jsdom ^30.0.1 → ^31.0.1 (mayor).
- Se incluyó el contenido del PR #782 (wrangler, OpenNext, Sentry, override de terser).

**Queda afuera:** eslint 9 → 10 (mayor). `eslint-plugin-jsx-a11y@6.10.2` declara como peer `eslint` hasta `^9`, y `npm install eslint@10.16.0` falla con `ERESOLVE`. No se forzó con `--force` ni `--legacy-peer-deps`: queda para cuando el plugin soporte eslint 10.

**Nota de herramienta:** `npm install vitest@5.1.0` falla con el npm 10.9.9 (`Cannot read properties of null (reading 'edgesOut')`, bug de arborist con los peers de vitest 5.1.0); el lockfile se generó con npm 11 y `npm ci` con npm 10 lo instala bien.
