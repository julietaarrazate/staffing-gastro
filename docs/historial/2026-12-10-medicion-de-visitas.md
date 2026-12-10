# Medición de visitas desde el día uno

**Pedido:** Julieta quiere saber desde el primer día cuánta gente entra a
Oído, de dónde viene y cuánto crece. Se eligió Cloudflare Web Analytics:
gratis, sin cookies y sin sumar otro proveedor (Cloudflare ya sirve la web).

**Qué cambió:**

- `frontend/next.config.ts`: la CSP permite el script
  (`static.cloudflareinsights.com`) y su reporte (`cloudflareinsights.com`).
  Sin eso el navegador lo bloqueaba.
- `frontend/components/MedicionVisitas.tsx` (nuevo, en `app/layout.tsx`):
  respaldo. Sólo carga el script si está `NEXT_PUBLIC_CF_ANALYTICS_TOKEN`.
- `frontend/app/privacidad/page.tsx`: la medición figura en lo que hace
  Cloudflare y en «Cookies y almacenamiento en tu navegador».
- Versión de términos `2026-12-10-1` en `frontend/lib/legal.ts` y en
  `backend/.../identity/domain/value_objects.py`, porque cambió el texto.
- `frontend/app/layout.tsx`: la descripción del sitio pasó de 84 a 146
  caracteres (LinkedIn avisaba que tenía menos de 100).
- Documentación: `SECURITY.md`, `DEPLOY.md`, `MAPA_DEL_CODIGO.md` y el
  tablero de la beta.

**Por qué así:** la documentación de Cloudflare no deja claro si la inyección
automática llega a páginas servidas por un Worker, que es el caso de Oído. Por
eso la CSP cubre las dos formas y queda el componente de respaldo, apagado
hasta que haga falta. La medición es agregada: no usa cookies ni
almacenamiento del navegador.

**Efecto a tener en cuenta:** al subir la versión de términos, cada persona
con cuenta ve una vez el cartel «Términos nuevos» y tiene que aceptar para
seguir (o cerrar sesión). Es el comportamiento decidido el 2026-11-26 para
cualquier cambio de texto legal. El freno del lado del servidor sigue apagado
(ADR-0035).

**Cómo se probó:** `npm run typecheck`, `npm run lint` (0 errores),
`npm run test:unit` (144 archivos, 1.349 pruebas) y `npm run build` en verde;
en el backend, las 34 pruebas de términos y sesión. Con la app compilada y
una etiqueta de prueba, en Chromium a 390×844, en claro y en oscuro: el script
carga, intenta reportar y no hay ninguna violación de CSP; `/privacidad`
muestra la frase nueva y «Última actualización: diciembre 2026». No se pudo
probar el reporte real ni la inyección automática: dependen de activar Web
Analytics en el panel con el sitio publicado.

**Queda abierto:** activar Web Analytics para `oido.com.ar` en Cloudflare y
comprobarlo en producción (ítem en el tablero, Etapa 6).

## Prueba que venció el mismo día

La corrida de E2E del PR falló en `e2e/subscription.spec.ts` («Pagado hasta» se
vuelve a pedir al volver a la pestaña). No era por este cambio: la prueba usaba
`paid_until = 2026-12-10T12:00Z` sin fijar el reloj, y pasada esa hora la
tarjeta dice «Venció el…» en vez de «Pagado hasta el…». Se le fijó el reloj
(`page.clock.setFixedTime`), como ya hacen otras pruebas. Con la versión
original falla; con el reloj fijo pasan las 14 de ese archivo.
