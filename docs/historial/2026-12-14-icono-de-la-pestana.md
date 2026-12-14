# El ícono de la pestaña se renueva en todos los navegadores (#862)

**Pedido:** Abril, 2026-12-14. En su compu la pestaña seguía mostrando el
ícono celeste de antes, aunque el sitio ya entregaba el tomate.

**Qué cambió:**

- `frontend/lib/site.ts`: `ICONO_V`, la versión del dibujo de los íconos
  (la fecha del ícono vigente).
- `frontend/app/layout.tsx`: las direcciones del ícono de la pestaña y del de
  Apple llevan esa versión (`/favicon.ico?v=…`, `/icon-192.png?v=…`,
  `/icon-512.png?v=…`, `/apple-icon.png?v=…`).
- `frontend/app/manifest.ts`: los tres íconos de la app instalada, lo mismo.
- `frontend/e2e/seo.spec.ts`: una prueba fija esas direcciones y revisa que
  respondan con una imagen.

**Por qué así:**

- **El archivo ya era el nuevo; lo viejo era la copia del navegador.** Los
  navegadores guardan el ícono de la pestaña por dirección y pueden tardar
  semanas en volver a pedirlo. Con una dirección distinta lo piden otra vez.
- **Los archivos siguen en su lugar** (`/favicon.ico` y los PNG): quien los
  pide por la dirección de siempre los sigue encontrando, y el logo de los
  datos estructurados (`lib/seo.ts`) no cambia.
- **En el manifiesto también:** el celular con la app instalada revisa el
  manifiesto y renueva el ícono cuando cambia la dirección.

**Queda abierto:**

- Cuando cambie el dibujo del ícono, cambiar `ICONO_V` (y la prueba).
- El ícono de la app ya instalada lo renueva cada celular a su tiempo.
