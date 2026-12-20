# La prueba «recarga por versión» deja de ser intermitente y la app no pierde chequeos (#927)

**Pedido:** Julieta, 2026-12-20. Motivo: una prueba intermitente puede poner en rojo la CI de cualquier PR.

**Causa real:** la E2E «con la app en uso no corta la pantalla» (`e2e/recarga-por-version.spec.ts`) disparaba `visibilitychange` con el primer pedido de `/version.json` todavía en vuelo, y `components/ActualizadorVersion.tsx` descartaba ese chequeo (`if (chequeando) return`). No era sólo la prueba: en la app real, volver a primer plano tras una ausencia larga mientras corría el chequeo periódico perdía la recarga inmediata hasta 10 minutos.

**Qué cambió:**
- `ActualizadorVersion.tsx`: un chequeo pedido con otro en curso ya no se descarta: se repite al terminar (una sola vez, con `recargarYa` si alguno de los pedidos lo pedía).
- La E2E retiene el primer pedido de `/version.json` hasta después del `visibilitychange`: ahora cubre el caso de forma determinista, sin `waitForTimeout` nuevos ni timeouts más largos.

**Medición:** con la prueba vieja, 1 falla en 40 corridas con 12 workers (con 4 workers no aparecía). Con la prueba nueva sobre la app vieja, 20 de 20 fallan; sobre la app corregida, 0 de 60 (`--repeat-each=20 --workers=4`, los tres tests del spec).
