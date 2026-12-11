# Dependabot: frenar Sentry 3 y `motion` 15 (#822)

**Pedido:** los PR de Dependabot, de la lista de pendientes de seguridad.
Julieta pidió (2026-12-11) elegir lo más seguro y dejar anotado lo hecho y
lo que falta, también con las versiones a actualizar.

**Qué se encontró:** los 10 PR sueltos (#804 a #813) ya no existen: al
agrupar las actualizaciones (#816), Dependabot los cerró y abrió dos, #817
(backend, 10 librerías) y #819 (frontend, 16). Ninguno se podía fusionar:

- **#817 tenía las pruebas en verde y apagaba los avisos de errores.** Trae
  `sentry-sdk` 3.0.2, que rechaza `send_default_pii` («Unknown option»).
  `setup_sentry` atrapa cualquier error para no tirar el arranque de la API,
  así que el servidor arrancaba sin Sentry y sólo quedaba una línea en el
  log. Comprobado instalando las versiones del PR y llamando a
  `setup_sentry` con un DSN de prueba: el cliente queda inactivo. Ninguna
  prueba lo ve, porque las pruebas corren sin DSN. Además la 3 junta más
  datos por defecto (`data_collection`).
- **#819 estaba en rojo por un error real.** Con `motion` 15, en una
  pantalla táctil con «reducir movimiento», el aviso desaparece en el acto y
  el segundo toque de un doble toque cae sobre «Cerrar» del asistente de
  publicar turno: se pierde lo cargado
  (`e2e/aviso-no-tapa-botones.spec.ts:349`). En una copia de `main` con las
  16 actualizaciones falló 3 de 3; con `motion` vuelta a 14.14.0 y las otras
  15 puestas, 18 de 18 en verde.

**Qué cambió:** `.github/dependabot.yml` frena la versión mayor de
`sentry-sdk` y de `motion`, con el motivo escrito al lado, igual que ya
estaba frenado `eslint` 10. Las correcciones de seguridad no se frenan.

**Por qué así:** las otras 24 actualizaciones son chicas y conviene
tomarlas ya. Las dos mayores piden trabajo propio: la de Sentry es una
decisión de privacidad (qué sale del servidor hacia un tercero) y la de
`motion` necesita adaptar una pieza y mirar las animaciones. Meterlas de
apuro en un PR de 26 librerías era la forma de que algo se rompiera sin que
nadie lo viera.

**Queda abierto** (anotado en el
[tablero](../planning/BETA_TABLERO.md), «Actualizaciones de librerías»):
rehacer #817 y #819 con la regla ya en `main` y fusionarlos; pasar a
Sentry 3; pasar a `motion` 15. Conviene sumar una prueba que falle si Sentry
no enciende: hoy ese error es invisible.

**Después del merge (2026-12-11):** con la regla en `main`, Dependabot cerró
solo #817 y #819. Los PR nuevos, sin esas dos versiones mayores, salen en su
próxima pasada semanal o cuando se le pida desde GitHub. Falta repetir sobre
ellos las dos comprobaciones antes de fusionarlos.
