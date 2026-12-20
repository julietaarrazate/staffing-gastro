# Vacíos que dicen qué hacer y botones apagados que dicen por qué (#PR) (#929)

**Pedido:** Julieta (2026-12-20), tanda 5 de la recorrida previa a la beta: arreglar de raíz los
estados vacíos que no decían qué hacer y los botones principales apagados sin explicación.

**Qué cambió:**

- **Vacíos.** `frontend/components/ui/EmptyState.tsx` exige por tipo un «qué hacer»: o una acción
  (`primaryAction` / `secondaryAction`), o `queHacer` (texto con el siguiente paso o cuándo se
  llena). Un vacío con sólo título, o con un subtítulo suelto sin acción, no compila. Suma
  `compacto` (sin ícono, para el vacío de una sección dentro de una tarjeta) y `liso: true` en la
  acción (blanca, para no sumar un segundo tomate). Marca `data-estado-vacio`.
  - Pasados al componente los vacíos que eran texto suelto: avisos (`NotificationBell`), reseñas
    (`WorkerReviews`), «Invitar a un turno» sin turnos abiertos (ahora con «Publicar un turno»),
    turnos de la ficha del admin, altas por origen, embudo y serie semanal.
  - Vacíos que no decían qué hacer: Guardados de Mis turnos (suma «Buscar turnos»), Buscar con
    «Urgentes» (suma «Ver todos los turnos»), Turnos en vivo (dice que la lista se actualiza sola),
    persona no encontrada y «Acceso restringido» del admin.
- **Botones apagados.** `frontend/components/ui/Button.tsx` suma `motivoApagado`: mientras el botón
  está apagado (y no mandando) muestra el motivo debajo y lo ata con `aria-describedby`; el botón va
  siempre en el mismo envoltorio, así no se vuelve a montar al habilitarse. También acepta
  `aria-describedby` para el motivo que la pantalla ya muestra en otro lugar.
  - Con motivo: Bienvenida (los cuatro «Continuar»/«Terminar»), Crear cuenta, Ingresar (control de
    seguridad y servidor ocupado), Restablecer, Guardar cambios del turno, Enviar a revisión (DNI y
    selfie; constancia de AFIP), Registrar compromiso, Guardar comercio (Captación), Códigos de
    recuperación.
  - Atados con `aria-describedby` al motivo que ya estaba: Continuar y Publicar turno (más el motivo
    que faltaba: «Elegí la zona del turno para publicar.»), Publicar evento, «Llegué» (su «se
    habilita 30 min antes») y «Invitar a un turno».
  - «Enviar» del chat, de soporte y del asistente: motivo para el lector de pantalla (`sr-only`); a la
    vista lo dice el placeholder del campo.
- **Pruebas.** El guardián de diseño (`frontend/e2e/guardian-diseno.spec.ts`) suma dos reglas: ningún
  botón principal apagado sin motivo visible (5) y ningún vacío mudo (6), y 20 filas nuevas: 15
  pantallas con las listas vacías (`vacio: true`, `VACIABLES` en `guardian-mocks.ts`) y 5 en estado
  apagado (formulario de registro, bienvenida del trabajador y del comercio, chat sin escribir,
  asistente). Unitarias: `components/ui/Button.test.tsx` y `components/ui/EmptyState.test.tsx` (con
  `@ts-expect-error` que se rompe si el tipo deja pasar un vacío mudo).

**Por qué así:** el motivo y el «qué hacer» quedan en los dos componentes de `ui/`, así una pantalla
nueva no puede olvidarlos sin que lo marque el tipo o el guardián. El pie de «Publicar turno» y de
«Publicar evento» conserva su lugar (arriba en el celular, a la izquierda en la compu: G14, U060) y
sólo se ata; el resto va debajo, como pidió la recorrida. Los botones que se apagan sólo mientras
mandan (postularme, elegir, aceptar invitación) no llevan motivo: no les falta nada.

**Queda abierto:** los paneles vacíos del comercio (`CieloPanel`, `PanelCompu`, `TarjetaSemana`)
tienen su diseño propio y ya traen su acción: no pasaron a `EmptyState`. ADM-07 (Captación con la
carga en pausa) pide decidir qué hace el botón «Traer comercios del barrio» mientras siga en pausa:
no se tocó.
