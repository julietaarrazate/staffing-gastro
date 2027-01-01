# Locales validados: el servidor y las pantallas del perfil y de administración (sin PR todavía)

**Pedido:** Abril, auditoría antes de la beta (2026-12-29): «el comercio tiene que tener la
dirección del comercio, no puede estar cambiando de dirección», «que cargue las diferentes
sucursales que tenga y eso se valida. Porque si no, cualquiera podría poner cualquier
dirección». Vio el dibujo 16 («hoy / propuesta»); el 2027-01-01 dejó la decisión en quien
coordina («lo que sea mejor para el sistema»). Se decidió hacerlo, con la seguridad primero y
apagado por defecto.

**Qué cambió:**

- **El comercio tiene locales.** Cada uno con nombre, dirección, barrio y punto, y un estado:
  en revisión, validado o rechazado (con el motivo). La dirección del perfil es el **local
  principal**: son el mismo dato. Un local nuevo, o uno al que le cambian la dirección o el
  punto, queda en revisión; cambiarle el nombre, no.
- **La administración los valida** desde una cola: ve de qué comercio es, si el negocio está
  verificado y el lugar. Puede rechazar con un motivo. Al comercio le llega el aviso. Se decide
  sobre lo que se vio: si el comercio cambió el lugar mientras alguien lo revisaba, no se
  decide nada y se vuelve a mirar.
- **El turno lleva su local** (`location_id`) y **copia de ahí la dirección**: lo que mande la
  pantalla en dirección, barrio y punto no se usa.
- **La regla dura entra apagada** (`LOCALES_VALIDADOS_OBLIGATORIO`). Prendida: un turno normal
  sólo se crea, se cambia de lugar o se publica en un local validado; una dirección suelta se
  rechaza diciendo qué hacer; un evento lo pide un comercio con algún local validado. Apagada
  no se rechaza nada de lo que hoy anda.
- **Una app de antes sigue andando:** manda la dirección y no el local; con la regla prendida
  el servidor reconoce el local validado por la dirección o por el punto (a 100 m).
- **Lo ya publicado no se traba:** corregir el horario o el pago de un turno no vuelve a
  discutir su lugar. Un borrador se publica con el lugar de su local como está en ese momento.
- La exportación de datos trae los locales y la baja de la cuenta los borra.

Técnico: `backend/app/modules/company/domain/locations.py` (entidad y reglas),
`application/locations.py` (casos de uso; `sincronizar_local_principal`),
`infrastructure/location_repository.py`, `api/locations.py` (`/companies/me/locations` y
`/admin/locations`); `backend/app/modules/shift/domain/lugar.py` (regla pura y puerto
`LocalesDelComercio`), `application/services.py` (`_en_su_lugar`, `_fijar_lugar_al_publicar`),
`api/dependencies.py` (adaptador). Migración `0093`: tabla `company_locations`, columna
`shifts.location_id` y el local principal de cada comercio que ya tenía la dirección completa,
**en revisión**. Pruebas: `backend/tests/test_locales_validados.py`.

**Por qué así:** [ADR-0063](../adr/ADR-0063-locales-validados.md). Hoy cualquier cuenta de
comercio puede citar a una persona en cualquier dirección; es un tema de seguridad de quien
va a trabajar. Entra apagado porque los locales que ya existen no los miró nadie: prenderlo
sin validarlos dejaría a todos los comercios sin poder publicar. Se descartó guardar la
dirección en un solo lugar (sólo en el local): demasiadas pantallas leen la del perfil.

**Lo que encontró la revisión (otro agente, antes de subir nada) y se arregló:**

- *El punto se podía correr sin que nadie lo mirara.* Mover el punto menos de 30 metros no
  mandaba a revisión, pero el punto nuevo se guardaba: de a 28 metros, un local validado
  terminaba a kilómetros y seguía validado. Ahora, si es «el mismo lugar», queda el punto que
  se validó.
- *Validar y mudar en el mismo instante.* El guardado de la validación sólo escribía el
  estado; si el comercio cambiaba la dirección justo entonces, quedaba validada una dirección
  que nadie vio (y al revés). El local lleva ahora un número de versión, como los turnos: el
  segundo guardado no pisa al primero y contesta «cambió mientras tanto».
- *Dos «Guardar» a la vez* en un comercio sin local principal daban un error del servidor:
  ahora el segundo vuelve a leer y usa el local que ya está.

Las tres tienen su prueba en `test_locales_validados.py`, y fallan con el código de antes.

Una segunda revisión lo aprobó con tres notas, también arregladas: cambiar la dirección del
perfil **sin mandar el punto** dejaba el perfil mostrando una dirección nueva al lado de un
local «validado» (ahora el local toma la dirección, conserva su punto y vuelve a revisión);
una de las pruebas de «dos cambios a la vez» no podía fallar (ahora comprueba que el segundo
intento conserva lo que pasó en el medio); y la migración podía crear un local ilegible si un
perfil tenía la dirección hecha sólo de saltos de línea (ahora pide al menos una letra).

**Las pantallas** (las hizo un agente en Sonnet; las revisó otro):

- **«Tus locales»** (`/profile/locales`, se entra desde el perfil del comercio): la lista con
  el estado de cada uno, el motivo si fue rechazado, y una hoja para sumar, corregir o borrar
  (`components/company/HojaLocal.tsx`). El lugar se elige en el mapa con el buscador que ya
  había (`MapAddressPicker`).
- **«Para validar»** (`/admin/locales`, con su número en el menú de administración y su
  tarjeta en «Hoy»): un local abierto por vez con su mapa (`components/admin/TarjetaLocal.tsx`),
  «Validar» y «Rechazar» con motivo. Entraron al guardián de diseño y a
  `MAPA_DEL_CODIGO.md`.
- La cuenta de pantalla vive en `frontend/lib/locales.ts` (con pruebas en `locales.test.ts`).

La revisión de las pantallas las **rechazó**: después de un «cambió mientras tanto», o de una
recarga que llegaba tarde, la tarjeta abierta pasaba a ser **otro** local con «Validar»
prendido: un toque validaba un local que nadie había mirado. Se arregló: el local abierto
queda fijo; si el comercio lo cambió, se ve lo nuevo con un aviso y los botones frenados un
segundo; si ya no espera, se abre otro avisándolo. La segunda revisión lo aprobó con tres
notas, también arregladas: el aviso se va al abrir otro renglón, un cambio chico (el punto
corrido unos metros) también avisa y frena, y la prueba del cartel de borrar ahora sí mide
el desborde. Pruebas: `e2e/locales-admin.spec.ts` y `e2e/locales-comercio.spec.ts`, 19
casos; seis fallan con las pantallas de antes del arreglo.

No se vio con el mapa de verdad: en la sesión las imágenes del mapa están bloqueadas. Hay
que mirarlo en un teléfono antes de prender nada.

**Queda abierto:**

- Prender el interruptor: primero validar los locales que ya existen y tener la pantalla
  nueva en todos los teléfonos. Con el «sí» de quien autoriza.
- Parte B: pedir un puesto en dos pantallas, con el local elegido de la lista (dibujo 15).
- Parte C: evento en otro lugar con nombre del lugar, revisión antes de salir y dirección
  exacta sólo para quien queda elegido.
- Los textos de `/terminos` y `/privacidad` sobre la validación: con la versión legal.
- Cuántos locales o eventos permite cada plan: no está decidido y no se programó.
