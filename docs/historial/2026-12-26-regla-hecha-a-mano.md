# Regla nueva: hecha a mano, no una planilla

**Pedido:** Julieta (2026-12-26). Después de probar el almanaque y los gestos dijo que eso hay
que tenerlo en cuenta siempre, «como una regla»: los gestos, los detalles y las decisiones que
hacen «que la app se sienta como hecha a mano, y que no se sienta como una planilla con campos,
como si fuese un form». Pidió además que quede escrito de la forma que mejor entiendan los
modelos, y con pedidos ya armados, porque ella describe lo que ve y no cómo se llama.

**Qué quedó:**

- `docs/design-system/hecha-a-mano.md` (nuevo): para quién se diseña y por qué una planilla
  falla; siete preguntas en orden antes de dibujar; las tres reglas de los gestos; cómo se llama
  cada cosa (con el nombre en inglés); cuándo un formulario sí está bien; qué hacer cuando el
  pedido llega sin palabras técnicas; cómo se comprueba; y seis pedidos listos para copiar.
- `CLAUDE.md`: una línea en «Reglas de dominio que se rompen fácil» y una fila en «Dónde está
  cada cosa». El detalle no se repite ahí, para no cargar cada sesión.
- `docs/design-system/README.md`: la fila del documento nuevo.

**De dónde sale cada parte:** las reglas de los gestos son las del 2026-09-26 («deslizar recorre,
postularse es un botón») más lo que Julieta pidió el 26/12 («gestos naturales, intuitivos… casi
sin explicación», «no aportemos complejidad… tener buen gusto»). La del arrastre que lleva la
misma animación sale de su pedido sobre el almanaque: conservar el pliegue de la hoja con el
dorso tomate aunque el gesto sea deslizar. Las del movimiento ya estaban en `motion.md` y sólo
se enlazan.

**Qué no cambia:** ninguna pantalla. Es un documento.

**Sin hacer:** no se midió con las evals de agentes si la línea nueva de `CLAUDE.md` cambia el
trabajo del revisor (`docs/reference/EVALS_AGENTES.md`); el revisor no fue tocado.
