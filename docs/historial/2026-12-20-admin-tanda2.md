# Panel de admin: captación a mano, encuesta compartible y atajos (#PR_TANDA2)

**Pedido:** Julieta, 2026-12-20 («arreglá todo» tras la recorrida previa a la beta). Criterio para el admin: «lo más simple para quien administre».

**Qué cambió:**
- ADM-07 `/admin/leads`: se sacaron el botón «Traer comercios del barrio» (siempre daba 409 con el refresco de OpenStreetMap apagado) y el selector de barrio. Ahora «Agregar comercio a mano» (el único tomate): nombre obligatorio; rubro, barrio, teléfono, email, Instagram o web y notas opcionales. Backend: `POST /admin/leads` (`LeadService.add_manual`, referencia propia `manual/<id>`, coordenadas 0, sin migración) y test pytest. El estado vacío explica qué hacer. La tarjeta «Comercios sin contactar» de «Hoy» ya no dice «Traer un barrio». El endpoint `import` y las tablas de copias quedan para la carga de Overture Maps.
- Encuesta: «Compartir la encuesta» en la pestaña Encuesta: link `https://www.oido.com.ar/encuesta?ref=whatsapp`, «Copiar link» y «Mandar por WhatsApp» (wa.me con mensaje corto en voseo). `/encuesta` ya se veía con la estética «Pase» en 390 y 1280, claro y oscuro: no se tocó.
- ADM-04 «Turnos en vivo»: cada tarjeta lleva a la ficha del comercio en `/admin/personas/[id]`. `GET /admin/live-shifts` suma `company_user_id` (campo nuevo, sin endpoint nuevo). No hay vista admin del turno.
- ADM-06 `/admin/servicios`: «Cargar vencimiento» elige el servicio de la lista del catálogo, con «Otro» para escribir.
- ADM-08: «Revisar identidad» lleva a `/admin/verificacion?persona=<id>`: esa persona va primera y resaltada (si no está en la primera página, la cola sigue trayendo).
- ADM-10: la ficha dice «Ver como esta persona»; Herramientas explica que sus cuentas son de muestra y lleva a Personas.

**Por qué así:** el alta a mano reusa el modelo `Lead` tal cual (osm_ref y coordenadas son obligatorios en la base): una referencia `manual/` evita la migración. «Ver como» ya existía en la ficha; sólo faltaba nombrarlo y enlazarlo.

**Queda abierto:** la carga de comercios desde Overture Maps (otra tanda).
