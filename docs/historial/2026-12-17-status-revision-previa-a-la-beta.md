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

**Queda abierto:** cargar las tandas que falten cuando Abril pase el
documento privado. El texto que el #876 suma a STATUS dice que ya se
mergeó con GitGuardian en rojo; hay que corregirlo en ese PR o al
mergearlo.
