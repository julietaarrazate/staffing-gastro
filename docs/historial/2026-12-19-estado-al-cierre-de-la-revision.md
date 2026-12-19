# 2026-12-19 — Estado al cierre de la revisión previa a la beta

**Pedido:** la sesión no dijo si Abril o Julieta; completar.

## Qué se hizo

Sólo documentos. `docs/STATUS.md` queda al día después del merge del #904: la fila 16 de la
revisión pasa a «en producción» y «Quién está en qué» vuelve a «nada abierto» (la línea no se
había borrado en el PR que se mergeó, para no pagar otra corrida completa).

## Dónde seguir

El orden de lo que sigue está en `docs/STATUS.md`, debajo de la tabla de la revisión previa a la
beta: pantalla «Servicios», PostHog, baja y exportación de datos, resto del dashboard, Claude
preparado y apagado, y la revisión completa de funcionalidad y experiencia.

## Sin comprobar al cierre

- La web en un navegador real contra producción (la red de la sesión no llega al dominio).
- Las migraciones en la base de producción, más allá de que la API y `/health/db` respondan.
- El asistente contra Gemini real (el juego de 40 casos no se corrió).
- El envío real de los mails de seguimiento de confirmación.
