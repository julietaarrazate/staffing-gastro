# Sesiones: la cuenta lleva una generación que coordina ingreso, renovación y cierre (#875)

**Pedido:** Abril (2026-12-17): cerrar el pendiente de seguridad P1 que dejó
la tanda de capacidad del alta (ADR-0040), cubriendo ingreso, renovación y
revocación coordinadamente, y no sólo el endpoint de renovación; con el caso
de la respuesta perdida del ingreso. Tres condiciones suyas al aprobar el
plan: los tokens ya emitidos valen como generación 0 (con prueba), no tocar
`PENDIENTE_OPERATIVO.md`, y subir seguido al borrador.

**Qué cambió:** para quien usa la app, nada visible salvo dos cosas que
mejoran. Cambiar la contraseña desde un dispositivo ya no deja afuera, un
rato después, al dispositivo donde se volvió a entrar. Y si la respuesta de
un ingreso se pierde, el navegador recupera la sesión en vez de cerrarse la
cuenta en todos lados.

Lo técnico ([ADR-0041](../adr/ADR-0041-generacion-de-sesiones.md)):

- Migración `0068`: `users.session_generation` y
  `two_factor_challenges.session_generation` (enteros, 0 por defecto).
- Todo cierre en bloque (contraseña nueva, reclamo con Google, suspensión,
  reuso de un token, alta de los dos pasos, script de plan B) sube la
  generación de la cuenta en la misma transacción que revoca las sesiones
  (`_close_all_sessions` en
  `backend/app/modules/identity/infrastructure/repositories.py`).
- Toda sesión nueva (ingreso, alta, Google, invitada, código de dos pasos,
  renovación, ventana de gracia) se guarda sólo si la cuenta sigue en la
  generación que vio quien validó la credencial, con la fila de la cuenta
  tomada en esa transacción (`generation_is_current` en
  `identity/infrastructure/generation.py`; `add`, `rotate` y
  `use_rotation_grace` del repositorio de sesiones, y la activación de los
  dos pasos).
- `IdentityService._open_session`: si la generación cambió, relee la cuenta
  una vez y entra sólo si la credencial validada sigue siendo la vigente.
- Los tokens llevan la generación (`gen`): el de acceso deja de servir en el
  acto cuando se cierran todas las sesiones (antes, hasta 15 minutos); el de
  renovación de una generación cerrada contesta 401 sin volver a cerrar todo;
  «Ver como» y el pase de los WebSocket también la llevan, y «Ver como»
  además la de la admin que mira (`igen`). Un token sin `gen` vale como de
  la 0.
- Revisión adversaria por otro agente: la confirmación de los dos pasos
  podía abrir una sesión con un token de antes de un cierre (arreglado),
  un ingreso que cruzaba la activación de los dos pasos se salteaba el
  código (ahora recibe el desafío), «Ver como» no dependía de la sesión de
  la admin (ahora sí), y tres rutas contestaban 500 en vez de 401
  (arreglado). Tres pruebas de `test_dos_pasos_admin.py` pasan de 403 a 401:
  el token de antes de activar ya no vale.
- El ingreso que reemplaza una sesión del mismo navegador la cierra como una
  rotación (`supersede`), con la ventana de gracia del ADR-0002.

**Por qué así:** un candado por cuenta solo no se puede sostener durante
bcrypt (ADR-0040) y SQLite lo ignora; un número solo deja el caso de dos
transacciones solapadas. Van los dos: el número para el hueco ancho, el
candado corto al guardar para el angosto. El resto de lo descartado está en
el ADR.

**Pruebas:** `backend/tests/test_generacion_de_sesiones.py` (corre en CI;
contra el código anterior fallan 33 de 34; la que pasa mira el
repositorio en un caso que ya andaba) y
`backend/tests/test_generacion_de_sesiones_postgres.py` (dos transacciones
solapadas; se corrió en la sesión contra Postgres 16: contra el código
anterior quedaba una sesión viva en los cinco casos solapados; con el cambio,
en ninguno). La receta para correrlas quedó en
`docs/reference/SESION_CLOUD.md` §2.

**Queda abierto:** el límite del ADR-0002 que no cambia (una respuesta que
tarda más de 30 s en llegar; el alcance real está en el punto 5 del ADR).
Las pruebas de Postgres no corren en CI.
