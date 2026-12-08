# La compu en tarjetas: ingreso y páginas públicas (ADR-0033)

**Pedido:** Julieta aprobó (2026-12-08) las maquetas de Ingresar, Crear cuenta, Recuperar, Restablecer, Verificar email, Bienvenida, Términos y Privacidad y la Encuesta en tarjetas.

**Qué cambió (sólo desde `lg`; celular y tablet igual, medido contra un build de `origin/main`):**
- **Ingresar, Crear cuenta, Recuperar, Restablecer, Verificar email** (`components/acceso/PantallaAcceso.tsx`): el lienzo, el título y la bajada en una fila alineados al logo, y dos tarjetas en la grilla de 12: la del formulario (la hoja hecha tarjeta) y la de Oído (cielo difuso, la frase y las dos fotos de hoy, una sola pieza para las cinco). 5+7 en las cuatro primeras y en Verificar; 7+5 en Crear cuenta, con nombre/fecha y email/contraseña en dos columnas. Mismo formulario, validaciones, mensajes, enlaces y redirecciones.
- **Barra de visitante desde `lg`** en esas cinco pantallas (la de las páginas públicas, `Navbar`): «Ingresar» / «Crear cuenta» con el actual marcado, como hoy. En celular y tablet no hay ningún encabezado en el DOM, como antes.
- **Bienvenida:** 4+8; a la izquierda «Tu perfil en tres pasos» (pastillas) y el aviso del mail, a la derecha el paso. Barra con sólo el logo.
- **Términos y Privacidad** (`PaginaLegal`, `IndiceLegal`): encabezado de una fila con la vuelta, índice sticky (3) y texto (9) en tarjetas, con el texto a 704 px centrado. No cambia ni una letra: no se sube `LEGAL_TERMS_VERSION`.
- **Encuesta:** la pregunta con el avance en la tarjeta protagonista (5) y las opciones con «Siguiente» adentro (7), mismo botón y manejador. Desde `lg` el cielo toma el tema de la app (antes siempre claro). Barra con sólo el logo. También la pantalla de «¡Gracias!».
- Pruebas: `e2e/compu-tarjetas-ingreso.spec.ts` (1440, 1920 y 390); se actualizaron con comentario «ADR-0033» `acceso-en-compu`, `legales-compu` y `encuesta` (medían la columna vieja). Maquetas en `docs/design-system/propuestas/compu-tarjetas/`.

**Por qué así:** `PantallaAcceso` es el mismo JSX: el cielo del celular pasa a `display: contents` y su título queda sobre el lienzo, así no hay dos árboles. Lo que cambia de lugar según el ancho (pasos y aviso de la bienvenida, botones de la encuesta, barra de visitante) usa `useEsCompu` para renderizarse en un solo lugar y no duplicar textos ni ids.

**Queda abierto:** `/historia` no se toca (presentación narrativa, como las pantallas con mapa). A 1024 px el placeholder de la contraseña en Crear cuenta se corta («Contraseña (mín. 8 caract…»). La barra de visitante aparece tras hidratar en estas pantallas (un salto de 61 px en la primera pintura de la compu).
