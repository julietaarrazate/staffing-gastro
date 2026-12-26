# Sin píldoras: enlaces de las páginas públicas y barra de arriba de Administración

**Pedido:** Julieta (2026-12-26). Marcó que en las páginas internas de la landing había botones
en píldora y que «la botonera tiene que seguir un criterio». Después mandó capturas de
Administración en su teléfono: en claro la barra blanca del logo quedaba sobre una franja gris y
«queda como cortado» contra el negro. Eligió sacar la píldora («¿de qué sirve la píldora ahí? …
No cumple ninguna función»).

**Criterio:** lo que se toca y tiene texto lleva la esquina de los botones (12 px); redondo, sólo
el botón que es un ícono; píldora, sólo la etiqueta que no se toca.

**Qué cambió, para quien usa la app:**

- **Páginas públicas** («Cómo funciona», «Para locales», «Para trabajar», «Precios», puestos…):
  los enlaces de «Más sobre Oído» y las listas de puestos dejan de ser píldoras.
- **Administración en el celular:** el logo y la campanita van directo sobre el negro, como en
  quien trabaja y el comercio. La barra sigue fija al bajar. A 768 px o más se ve igual.
- **Desplegable de avisos de Administración:** «Marcar todas como leídas» salía en blanco sobre
  la tarjeta clara en la compu; ahora se lee, en el celular y en la compu.

**Lo técnico:**

- `ENLACE_PUBLICO` en `components/publicas/PaginaPublica.tsx`, usado en los cinco lugares que
  tenían el estilo copiado.
- `app/globals.css`: se borró el bloque `@media (max-width: 767.98px)` de `.barra-compu` (la
  píldora y la franja `::before`) y la barra negra dejó de estar sólo desde 768 px. Sigue midiendo
  64 px, así que `--chrome-top` no cambia.
- El blanco de la barra ya no alcanza a lo que cuelga de `.panel-avisos`.
- Pruebas: `e2e/paginas-publicas.spec.ts` (esquina de los enlaces) y `e2e/admin-suave.spec.ts`
  (barra negra sin píldora a 390 px; «Marcar todas» a 390 y 1280 px).

**Por qué así:** la franja del color del papel sólo tenía sentido cuando las pantallas del admin
arrancaban claras; desde el 14/12 (ADR-0039) arrancan en negro. Pintar sólo la franja de negro
dejaba una cápsula blanca que ningún otro rol tiene. Esto reemplaza, para el celular, lo que
decía ADR-0032 (la píldora se conservaba ahí).

**Queda abierto:**

- Los filtros en píldora del resto de la app (`.chip-suave` y otras): van en otro PR.
- La franja clara detrás de la barra de abajo de Administración.
