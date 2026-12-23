# 2026-12-23 · El «+» de las preguntas, al costado también en Safari

**Pedido:** Julieta, por la devolución del diseñador: «en desktop se rompe un poco,
el signo "+" queda abajo de la pregunta».

**Causa:** el renglón era un `<summary>` con `display: flex`, y hay versiones de Safari
que lo dibujan como un bloque común (WebKit 167111): el «+» caía al renglón de abajo.
En Chromium se ve bien en nueve pantallas; forzando ese comportamiento sale igual a lo
que describe el diseñador. Falta que confirme su navegador y su versión.

**Qué cambió:** el `flex` pasó a una caja adentro del `<summary>`, en los tres lugares
que lo usaban: la landing (`pase/Preguntas.tsx`), las páginas públicas
(`publicas/PaginaPublica.tsx`) y `landing/Preguntas.tsx`, que hoy no se ve en ninguna ruta. En los
demás navegadores se ve igual que antes.

**Prueba:** «el «+» de las preguntas queda al costado aunque el navegador no le respete
«flex» al renglón», en `/` y `/como-funciona`, a 320, 390 y 1440 px.
E2E completa en la sesión: 1.900 pasaron, ninguna falló y 21 se saltean siempre; 1.741 unitarias.

**Queda abierto, de la misma devolución (nada de esto cambia acá):** un título y más
presencia para las preguntas, y volver a mostrar cómo funciona Oído. Se comparan
opciones en una página privada antes de tocar la landing.
