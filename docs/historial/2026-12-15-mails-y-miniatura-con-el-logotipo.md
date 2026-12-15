# Los mails y la miniatura para compartir, con el logotipo nuevo

**Pedido:** Abril: que el logotipo del diseñador (Juani Obregón) quede en todo lo que todavía mostraba el «oído» escrito a mano, para poder indexar y pulir SEO y GEO con la marca unificada. Lo gratis se adelanta; la letra con licencia queda aparte.

**Qué cambió:**

- **Los nueve mails** llevan el logotipo en el encabezado (blanco, 40 px de alto) y en el pie (tinta): `backend/app/modules/notification/domain/email_templates.py` pide `logotipo-blanco.png` y `logotipo-tinta.png` de `frontend/public/mail/`.
- **La miniatura al compartir un link** (`frontend/lib/og-brand.tsx`) lleva el logotipo en blanco sobre el mismo tomate: `frontend/assets/og/logotipo-blanco.png`, medidas en `OG_LOGOTIPO` (`lib/og.ts`).
- La dirección de la miniatura lleva la fecha del dibujo (`OG_IMAGE_URL`, `/og/oido.jpg?v=2026-12-15`): Abril vio que al compartir seguía saliendo el isotipo anterior, porque WhatsApp y las redes la guardan por dirección.
- Las tres imágenes las escribe `frontend/scripts/build-icono-app.py` desde `assets/og/logotipo-2026-12.png`.
- La entrada del PR 866 (`2026-12-15-landing-dos-lados-y-logotipo.md`) decía «en borrador» y «a prueba»: se mergeó el 2026-12-15 con el sí de Abril.

**Por qué así:** archivos nuevos en vez de pisar `isotipo-*.png`: los mails ya enviados piden esos con el ancho de la palabra escrita a mano, y con otra proporción se verían deformados. Por eso siguen publicados (y el test lo exige).

**Queda abierto:** el símbolo para tamaños de menos de 24 px (favicon de 16 px, `LogoMark`), que tiene que mandar el diseñador; la letra del logotipo (Gotham, con licencia) no se usa en la app: lo decide Abril después de ver la app en producción. En chats donde el link ya se compartió, la vista previa vieja queda: la nueva sale al compartirlo de nuevo.
