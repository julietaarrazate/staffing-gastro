# Regla: la prueba corta para los arreglos de la landing (#943)

**Pedido:** Julieta (2026-12-23). Preguntó por qué corría la prueba completa si
sólo se tocaba la landing, y aceptó acortarla «si no pierde seguridad».

**Qué cambió:** sólo documentos. `docs/adr/ADR-0051-prueba-corta-para-la-landing.md`
dice cuándo vale la corta, qué corre y qué sigue exigiendo la completa.
`CLAUDE.md`, la ADR-0050 y `docs/STATUS.md` apuntan ahí.

**Cómo se cuidó la seguridad:** GitHub sigue corriendo la E2E esencial
(privacidad, ingreso, recorridos) al marcar un PR listo; no se tocó, ni
Security, ni la completa de los jueves. Dos pruebas de sesión no estaban en la
esencial (`sesiones-abiertas` y `admin-dos-pasos`): entraron en la corta. Y la
corta vale sólo si el cambio no toca piezas ni estilos que use otra pantalla.
