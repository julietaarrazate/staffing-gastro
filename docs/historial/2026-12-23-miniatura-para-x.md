# La miniatura para X: una dirección que cambia con el dibujo

**Pedido:** Julieta (2026-12-23): «¿las miniaturas están optimizadas para compartir? Quise
compartir por X y no mostraba el logo de oído».

**Qué pasaba:** la web entregaba bien la imagen, con el logo nuevo. Pero X guarda cada
imagen por su dirección, y la nuestra (`/twitter-image?b2cb…`) no cambió con el dibujo: Next
arma ese código con el archivo `app/twitter-image.tsx`, que es el mismo desde el 2026-10-05,
y no con lo que dibuja. Se comprobó con dos copias de la web, de antes y después del cambio de
logo del 2026-12-15: misma dirección, dibujos distintos. Así, X puede seguir mostrando el
«oído» escrito a mano. No se pudo ver qué mostró X en el teléfono de Julieta.

**Qué cambió:**

- X tiene su miniatura en `/og/oido-x.jpg?v=<fecha>`, como ya la tenía WhatsApp. La fecha es
  una sola para las dos (`OG_DIBUJO` en `lib/og.ts`). El dibujo es el mismo.
- Las páginas públicas (26) le daban a X la cuadrada de WhatsApp, que recorta arriba y
  abajo. Ahora todas dan la apaisada (`X_COMUN`).
- `/encuesta`, que se comparte por WhatsApp, no tenía imagen para WhatsApp: ya la tiene.
- `/twitter-image` sigue respondiendo en Cloudflare, con la misma imagen, por los links ya
  publicados (en local da 404).

**Pruebas:** `lib/og.test.ts` dibuja la miniatura y falla si cambió sin cambiar la fecha.
`e2e/seo.spec.ts` recorre siete páginas y pide las dos imágenes.

**Queda igual:** un posteo ya publicado puede seguir con la miniatura vieja; eso lo decide X.
