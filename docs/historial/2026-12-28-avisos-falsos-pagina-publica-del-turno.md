# La página pública de un turno no sirve para un aviso falso

**Pedido:** Abril, 2026-12-28, siguiendo la auditoría antes de la beta («arreglalo
todo», tercer grupo: avisos falsos). Hallazgos P1 y P2 del repaso de la web pública;
la decisión C26 la dejó en «lo que sea mejor para el sistema».

**Qué cambió:**

- **Sólo los comercios verificados se anuncian a los buscadores.** Una cuenta recién
  creada podía llamarse como cualquier local, publicar un turno y quedar en el mapa
  del sitio y en Google como oferta de trabajo de ese local. Ahora el mapa del sitio
  (`GET /shifts/public-index`) lista sólo turnos de comercios verificados por Oído, y
  la página de un comercio sin verificar lleva `noindex` y no le pasa la oferta a
  Google. El enlace que se comparte por WhatsApp sigue abriendo igual, con su vista
  previa. Archivos: `backend/app/modules/shift/api/routes.py` (`public_index`,
  `get_shift_public`, `_comercios_verificados`), `shift/api/schemas.py`
  (`ShiftPublicResponse.company_verified`), `frontend/lib/seo.ts` (`jobPostingDe`,
  `robotsDelTurno`), `frontend/app/turno/[id]/page.tsx`, `frontend/lib/types.ts`.
- **Los textos del comercio no salen para afuera con un contacto adentro.** El
  nombre, la vestimenta, la dirección y la zona los escribe quien publica. Si alguno
  trae un teléfono, un enlace, un mail o un usuario de redes, ese dato va vacío en la
  página pública y el resto del turno sale como siempre. Pieza nueva:
  `backend/app/modules/shift/domain/texto_publico.py`, sobre el filtro que ya
  comparten el chat y las reseñas (`app/core/filtro_de_texto.py`).

**Por qué así:** es lo más angosto y lo que se puede deshacer. No se rechaza nada al
guardar ni cambia lo que ve quien tiene sesión: eso es otra decisión (si un turno
puede llevar datos de contacto, IA9 y C21 de la lista de la auditoría) y sigue
abierta. Acá se cierra sólo lo que cualquiera ve sin cuenta y lo que se le dice a
Google. Se descartó sacar de la página pública el nombre de un comercio sin verificar:
el enlace compartido dejaría de decir de quién es el turno.

**Cómo se probó:** `backend/tests/test_turno_publico_avisos_falsos.py` (19 casos: el
turno de un comercio sin verificar no entra al mapa del sitio y entra cuando lo
verifican; un pedido pendiente no alcanza; textos con y sin contacto; la página
pública sin la vestimenta ni la zona con contacto) y `frontend/lib/seo.test.ts`. Las
pruebas viejas del listado (`test_shift_public_index.py`) cuentan a todos los
comercios como verificados para seguir probando sus otras reglas.

**Queda abierto:** durante la beta hay que verificar a los comercios que se quieran
ver en Google (hoy se hace a mano desde Administración). IA9 y C21, como arriba.

**Límite conocido (lo marcó la revisión):** un comercio ya verificado puede cambiarse
el nombre desde su perfil y sigue contando como verificado, así que su página pública
se sigue anunciando con el nombre nuevo. Para la beta alcanza con que la verificación
la da Administración a comercios que conoce; cerrar esto del todo (que cambiar el
nombre pida verificar de nuevo, o que el cambio lo apruebe Administración) es una
decisión de producto que queda anotada en la lista de pendientes.
