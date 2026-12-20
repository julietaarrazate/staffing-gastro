# CI con cupo de minutos: E2E esencial en cada PR y completa en la sesión (#928)

**Pedido:** Julieta, 2026-12-20. Antes de pasar a privado este repo y otros de su cuenta, que los minutos de GitHub Actions alcancen para todos sin perder pruebas ni seguridad.

**Medición:** las últimas 300 corridas (27 horas, 12 PRs) gastaron 1.233 minutos: 686 la CI de los PRs listos, 249 la CI que corría además en cada subida, 194 Security y 104 corridas a mano. En privado el cupo es de 2.000 por mes para toda la cuenta y la máquina tiene 2 procesadores en vez de 4.

**Qué cambió (ADR-0050):**
- `ci.yml`: sin `push`; en cada PR listo, la E2E esencial (`frontend/e2e/ESENCIALES.txt`, 27 archivos y ~400 pruebas: seguridad, privacidad, acceso, recorridos de cada rol, admin, app viva y guardián de diseño; la landing quedó fuera porque cambia poco y la cubre la corrida del jueves); la completa con la etiqueta `e2e-completa`, los jueves sobre `main` y a mano. El frontend es un solo job (no repite `npm ci` y build), con tope de tiempo, y el reporte de Playwright se guarda sólo si falla, por 3 días (antes la ruta del reporte apuntaba fuera de `frontend/` y no subía nada).
- `playwright.config.ts`: 2 procesos fijos en CI.
- Security no cambia: en cada subida y en cada PR, también en borrador, y los lunes.
- `CLAUDE.md`: la regla de pruebas por PR; `SESION_CLOUD.md`; guía para los otros repos en `docs/reference/CI_MINUTOS.md`.

**Medición de la E2E esencial** en la sesión limitada a 2 procesadores, con 2 procesos y la máquina cargada con otros trabajos: 446 pruebas en 12,2 minutos (2 fallas de la landing por la carga; solas pasan 40 de 40). Sin la landing quedan ~400.
