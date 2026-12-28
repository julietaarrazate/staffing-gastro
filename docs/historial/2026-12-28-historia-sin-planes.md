# `/historia` ya no muestra los planes con precio

**Pedido:** Abril, 2026-12-28, siguiendo la auditoría antes de la beta (tercer grupo).
Hallazgo P3 del repaso de la web pública, decisión C28.

**Qué cambió:** la portada anterior (`/historia`, la que se guarda para grabar reels)
mostraba tres planes con precio y botones «Elegir», mientras la portada y `/precios`
dicen que durante la beta no se cobra. Se le sacó esa parte. El pie sigue llevando a
`/precios`, que no tiene montos. `frontend/components/landing/story/LandingStory.tsx`
deja de usar `Carta.tsx`; el archivo queda en la carpeta para cuando se anuncien.
Además decía «Desde $9.900 por mes» en dos lugares más (bajo los botones del comienzo
y en la banda del final): ahora dicen «Durante la beta no se cobra», como `/precios`.
Lo encontró la prueba nueva al correrla.

**Cómo se probó:** prueba nueva en `frontend/e2e/landing.spec.ts` («/historia no
muestra planes con precio ni los pide»), que falla con el código de antes.

**Queda abierto:** los montos todavía salen sin sesión por
`GET /subscription/plans/public` (los usa la pantalla de planes de adentro).
