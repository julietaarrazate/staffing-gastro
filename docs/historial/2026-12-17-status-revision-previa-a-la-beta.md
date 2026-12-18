# STATUS: la revisión previa a la beta, en un solo lugar (#880)

**Pedido:** Abril (2026-12-17): ordenar lo que quedó abierto de la revisión
del 2026-12-16 y de las anteriores, para que Julieta pueda seguir con lo
pendiente sin reconstruirlo desde los PRs.

**Qué cambió:** solo documentación.

- `docs/STATUS.md` tiene una sección nueva, «Revisión previa a la beta
  (2026-12-16): por dónde va», antes de «Qué sigue». Lleva una tabla con
  cada tanda, su PR y su estado (#873 en producción, #875 y #876 listos para
  revisión, los textos de la verificación de identidad sin empezar), lo que
  la revisión deja abierto, y los pendientes de seguridad de revisiones
  anteriores que siguen abiertos.
- «Quién está en qué» anota los PRs abiertos (#875, #876 y este).
- Se borraron dos pendientes que el código ya resolvía:
  - «Antes del 17/12: revisar la excepción de picomatch (#612)»: la excepción
    se sacó el 2026-12-04, porque el aviso ya no aparecía
    (`docs/reference/SECURITY.md`).
  - El «rate limit detrás del proxy de Render» del ítem 8 (auditoría del
    2026-10-10): desde la etapa 3 de Cloudflare (2026-10-15) el límite toma
    la IP real (`backend/app/core/edge.py`, `client_ip`).

**Por qué así:** la revisión se fue haciendo en PRs sueltos y su estado solo
se veía leyendo cada PR. La lista completa de hallazgos no va en el repo,
que es público: queda en un documento privado y la sección lo apunta.

**Al día con `main` (2026-12-18):** mientras el PR estaba abierto se
mergearon el #875, el #876 y el #881 (los textos de la verificación, la
tanda 4): las cuatro tandas conocidas quedan en producción en la tabla, y
«Quién está en qué» ya no los lista.

**La lista completa (2026-12-18):** no había un documento privado. La lista
la mandó la sesión «Auditoría previa a beta» (2026-12-16): las tandas 1 a 4
hechas y las 5 a 10 como propuesta sin aprobar. Se cargaron con el tema y la
prioridad, sin detalles que sirvan para atacar la app, junto con las
decisiones de producto pendientes y lo que se hace en paneles.

**Queda abierto:** que Abril apruebe o cambie el orden de las tandas 5 a 10.
