# El botón contesta (#976)

**Pedido:** Julieta (2026-12-27): los efectos de los botones entran en el mismo PR visual que la
segunda vuelta del evento y del perfil.

**Qué cambió:**

- `Button`: se hunde al tocarlo, dice qué está haciendo mientras manda (`textoCargando`) y
  confirma con una palabra (`listo`, con `useListo`). Las reglas, en
  `docs/design-system/motion.md`. Dejó de usar la librería de animación para el toque: es CSS y
  respeta «reducir movimiento», que antes no miraba.
- «Entrando…», «Publicando…», «Guardando…», «Enviando…», «Eligiendo…» en las acciones
  principales. Los botones chicos de una fila (Elegir, Postularme en una lista) siguen sólo con
  el giro. Ninguno se achica mientras manda.
- Los tres «Copiar» de Administración usan la misma pieza.
- El botón secundario de los carteles («Volver», «Ahora no») lleva un filete: de día quedaba
  blanco sobre blanco y se leía como un texto suelto.

**Queda para otro PR:** los filtros en píldora de unas 29 pantallas y el selector con la marca que
se desliza.
