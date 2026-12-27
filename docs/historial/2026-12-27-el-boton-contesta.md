# El botón contesta (#976)

**Pedido:** Julieta (2026-12-27): los efectos de los botones, ya aprobados, se prueban primero en
Administración.

**Qué cambió:**

- `Button`, en toda la app: se hunde al tocarlo. Dejó de usar la librería de animación para eso:
  es CSS y respeta «reducir movimiento», que antes no miraba. No se achica mientras manda.
- En Administración, además, dice qué está haciendo mientras manda (`textoCargando`) y confirma
  con una palabra (`listo`, con `useListo`), por ejemplo los «Copiar». Las reglas, en
  `docs/design-system/motion.md`.

**Queda para otro PR:** en las pantallas del comercio y de quien trabaja, la palabra mientras manda
(«Entrando…», «Publicando…»); que el botón responda al pasar el mouse; los filtros en píldora de
unas 29 pantallas; y el filete del botón secundario de los carteles, que de día se lee como un
texto suelto.
