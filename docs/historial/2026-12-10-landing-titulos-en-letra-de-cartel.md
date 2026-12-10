# Los títulos de sección de la landing pasan a la letra de cartel (#800)

**Pedido:** Julieta (2026-12-10), con #799 ya publicado: «lo que dice alguien
cerca y sin comisión, esa [fuente] ya no va más». Vio el antes y el después
sobre el sitio publicado (https://claude.ai/artifact/S7CU4Y3gvigyV5Fxpd4Sei)
y confirmó que hablaba de la fuente.

**Qué cambió:** «Alguien libre, a pocas cuadras», «Sin comisión por turno»,
«Turnos cerca tuyo, cuando quieras» y «Preguntas frecuentes» van en Anton, en
mayúsculas y en el azul de la marca (claro sobre el panel de noche). Los
textos no cambian. Con esto toda la landing usa una sola letra de títulos.

- `frontend/app/globals.css`: `.landing-h2` usa `--font-cartel`; más chica a
  menos de 360 px y en la vista de dos columnas, donde «A POCAS CUADRAS» (que
  no corta) se salía de la columna.
- `frontend/components/landing/letras.ts`: Abril Fatface ya no se carga.
- `docs/design-system/typography.md` y `docs/STATUS.md`: al día.

**Por qué así:** Julieta nombró dos títulos; se cambiaron los cuatro que
compartían la letra para que la página no quedara con dos fuentes de título.
Van sin efecto de entrada: el movimiento queda en «Pedilo como lo dirías».

**Queda abierto:** nada nuevo. Sigue lo de #799 (el plan en la pizarra en
letra de cartel; el título blanco de la comanda sostenido por el relieve).
