# La ficha pública y Mi perfil de quien trabaja en tarjetas (ADR-0033)

**Pedido:** Julieta aprobó (2026-12-08) las maquetas `ficha-trabajador` y `perfil-trabajador`
(`docs/design-system/propuestas/compu-tarjetas/`): la ficha pública es la ficha de Candidatos a pantalla
completa, y Mi perfil usa la misma forma, para que quien trabaja se vea como lo ve el comercio.

**Qué cambió:** sólo desde `lg` (1024 px); el celular y la tablet siguen con el cielo y la hoja.
- `/workers/[id]`: lienzo sin cielo ni hoja, la vuelta como `.boton-compu-cuadrado` y la grilla de 8 + 4.
  Izquierda: la tarjeta protagonista (avatar, «Nombre, edad», lugar, «Identidad verificada», «Agregar a
  favoritos» sólo para el comercio, sin «Elegir», y los cuatro indicadores) y «Sobre <nombre>». Derecha:
  «Reseñas» con su contador e «Insignias».
- `/profile` (worker): la misma tarjeta protagonista con la cámara de la foto, el nombre con su lápiz, «Nivel …»,
  la identidad, el lápiz de editar perfil y los cuatro indicadores; «Reseñas» (con «Ver las N reseñas» en su
  cabeza) e «Insignias». Derecha: «Disponible ahora» (el texto de privacidad entero y su único ámbar),
  ganancias y cancelaciones, los accesos y la nota de identidad. La verificación pendiente va en su tarjeta, debajo
  de la protagonista.
- Técnico: pieza compartida `frontend/components/profile/TarjetaPersonaCompu.tsx` (`TarjetaPersona`,
  `indicadoresDe`, `IndicadoresPersona`), que ahora también usa `candidate/FichaCandidato` (mismo DOM, verificado
  contra `origin/main`); `FichaTrabajadorContenido` suma `enGrilla` y `FavoriteToggle` la variante `compu`;
  `AvailableNowToggle` suma `enTarjeta` y `ReceivedReviews` suma `verEnCabeza`. Pantallas en `app/workers/[id]/page.tsx`
  y `components/worker/PerfilTrabajador.tsx` (rama `useEsCompu`). Prueba: `e2e/compu-tarjetas-ficha-perfil.spec.ts`.

**Por qué así:** se reutilizó la cabeza de Candidatos en vez de un diseño nuevo, así las tres pantallas dicen
lo mismo con la misma forma. Los indicadores de la ficha y el perfil van con la calificación primero (como la
maqueta); Candidatos conserva su orden. «Años de experiencia» deja la lista de la derecha (es un indicador) y
vuelve a ella sólo si son cero. La tarjeta de reseñas del perfil se llama «Reseñas» en la compu (en el celular y
en Mi comercio sigue «Reseñas recibidas»).

**Queda abierto:** nada de esta pantalla; falta lo que marca `docs/planning/ESCRITORIO_PANTALLAS.md`.
