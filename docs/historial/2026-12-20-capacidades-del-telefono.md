# Micrófono y avisos en teléfonos reales: un solo módulo de capacidades (#924)

**Pedido:** Julieta (2026-12-20): resolver de raíz lo que más va a fallar en teléfonos reales durante la beta, el micrófono (dictado de los asistentes y de «Publicar turno») y los avisos, sobre todo en iPhone sin la app instalada.

**Qué cambió:**
- `frontend/lib/capacidades.ts`: módulo único que dice, para el micrófono y los avisos, uno de seis estados: `disponible`, `pendiente` (anda y pide permiso al primer toque), `denegado`, `sin_soporte`, `instalar` (avisos en iPhone/iPad sin la app en la pantalla de inicio) y `sin_conexion`. Absorbe `lib/push-estado.ts` (borrado) y la detección de plataforma e instalada de `lib/instalar.ts` (que la re-exporta); `isPushSupported` de `lib/push.ts` pasó a ser `soportaAvisos`. Hook `useCapacidad` (se relee al volver a la pestaña, al cambiar la conexión y al cambiar el permiso del micrófono) y `leerCapacidad` para código que no es un componente.
- `frontend/components/ComoHabilitarlo.tsx`: el único cartel de ayuda, en español rioplatense llano y sin acento de color. Reemplaza los textos sueltos de los dos asistentes, de «Publicar turno» y de Ajustes.
- Pantallas: asistentes del comercio y del trabajador, «Publicar turno» y Ajustes. Si el micrófono no puede andar (sin dictado, bloqueado en el navegador, sin internet) **no hay botón**, sólo la explicación; antes quedaba un botón apagado. Si falló recién por permiso (navegador sin API de permisos, como Safari) el botón queda para reintentar y se muestra el cómo habilitarlo. Ajustes suma «Sin conexión» y «No disponible» (iPhone con iOS anterior a 16.4) a «Bloqueadas» y «Sin instalar». El pedido de avisos tras una acción (`lib/push-prompt-context.tsx`) y el cartel del inicio del trabajador (`app/feed/page.tsx`) preguntan al mismo módulo.
- Pruebas: `lib/capacidades.test.ts` (unitarias de cada navegador y estado), `e2e/capacidades-telefono.spec.ts` (cada estado forzado con stubs, a 390 y 1280 px, claro y oscuro, e iPhone con user agent de Safari), `e2e/asistente-dictado.spec.ts` ajustado (sin dictado ya no hay botón apagado).

**Por qué así:** la regla «nunca un botón que no va a andar sin decir por qué» estaba repartida en cinco lugares con criterios distintos (la detección de Web Speech, la de push, la de iPhone e instalada, y tres textos). Centralizarla evita que la próxima pantalla con micrófono o avisos la repita mal. Se eligió que el micrófono sin conexión no ofrezca el botón porque el dictado del navegador manda el audio a un servicio: sin internet no anda.

**Queda abierto:** sólo se confirma en un teléfono de verdad: el permiso del micrófono en Safari de iPhone (no informa su estado: se aprende al fallar), el dictado en Chrome de Android con la app instalada, y que los avisos lleguen en un iPhone con iOS 16.4 o más y la app en la pantalla de inicio.

## Después de la revisión

- El Inicio relee el estado de los avisos al volver la conexión (antes sólo al volver a la pestaña): sin red quedaba diciendo «volvé en un rato» aunque ya estuviera suscripta.
- Si se corta la conexión mientras se dicta, el botón del micrófono sigue a la vista para poder cortar el dictado a mano.
