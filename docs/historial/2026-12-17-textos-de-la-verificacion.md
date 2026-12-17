# Lo que la app dice de la verificación y de los avisos, sin prometer de más (#881)

**Pedido:** Abril, dentro de la revisión previa a la beta: que lo que lee cada uno sobre la
verificación de identidad y sobre los avisos de turnos nuevos coincida con lo que de verdad pasa.

**Qué cambió (pantallas):**

- **Inicio del trabajador, verificación.** Con la verificación obligatoria (`verificacion_requerida`
  del perfil) y la identidad sin verificar ni en revisión, arriba aparece un cartel «Verificá tu
  identidad para que te puedan elegir», que lleva al perfil. Postularse sigue libre; el cartel dice
  que un comercio sólo puede elegir a quien está verificado. Con los documentos en revisión, o sin
  la regla, no aparece. `frontend/app/feed/page.tsx`, `frontend/components/PerfilFaltanteCard.tsx`
  (prop `testId`, para que las pruebas distingan este cartel del de perfil incompleto).
- **Inicio vacío, avisos.** Decía «te avisamos cuando salga uno» aunque la persona nunca hubiera
  activado los avisos. Ahora depende de si este dispositivo está suscripto de verdad (no alcanza
  el permiso del navegador: se pueden haber apagado desde el perfil): suscripto, el texto de
  siempre; si se puede activar, invita a hacerlo y el botón es «Activar avisos» (también cuando hay un cartel
  arriba: Buscar queda en la barra); bloqueado o sin soporte, no promete nada. En «Ver como» no se
  ofrece activar (suscribiría el navegador del admin). Si activar falla, un aviso lo dice y el
  botón queda para reintentar; se vuelve a leer al volver a la pestaña.
- **Perfil, tarjeta de verificación.** Con la regla obligatoria dice que lo es y para qué
  («podés postularte igual, pero un comercio sólo puede elegirte…»); en revisión dice que la mira
  una persona del equipo y que avisa por mail. `frontend/components/worker/IdentityVerificationCard.tsx`
  (prop `requerida`), `frontend/components/worker/PerfilTrabajador.tsx`.
- **Turno publicado (comercio).** «Los mejores trabajadores disponibles cerca tuyo ya pueden
  postularse» pasó a «Les avisamos a quienes trabajan en la zona. Las postulaciones te aparecen en el
  turno»: el comercio no lee que hay gente cerca cuando no se sabe. `frontend/components/ShiftPublishedNextSteps.tsx`.

**Qué cambió (mails):** con `VERIFICACION_OBLIGATORIA` prendida (lo está en Render desde el
2026-11-27, #755), la bienvenida del trabajador ya no presenta la verificación como un sello que
suma: dice que sin ella un comercio no puede elegirte. El recordatorio de verificar contestaba
«¿Es obligatoria? No»; ahora contesta según el ajuste. Las dos plantillas reciben
`verificacion_obligatoria` (`backend/app/modules/notification/domain/email_templates.py`) y sus
llamadores le pasan `settings.verificacion_obligatoria`
(`identity/application/services.py`, `verification/api/routes.py`). Con el ajuste apagado, los
textos son los de antes.

**Pruebas:** `e2e/cerca-es-cerca.spec.ts` (avisos según el permiso y la suscripción, activar que
falla, y con cartel arriba),
`e2e/alta-a-medias.spec.ts` (cartel de verificar: aparece, y no aparece en revisión, verificado o
sin la regla), `components/worker/IdentityVerificationCard.test.tsx` (textos con y sin la regla);
`backend/tests/test_email_templates.py`, `test_email_verification.py` y `test_verification.py`
(las dos plantillas con y sin la regla, y que el servicio y la ruta le pasan el ajuste).

**Por qué así:** se cambia el texto según el dato que ya trae el perfil, sin endpoints nuevos.
El cartel del Inicio no insiste si ya mandó los documentos. No se promete un plazo de revisión
hasta que el equipo decida cuál puede cumplir.

**Revisión adversaria:** otro agente encontró que con el permiso dado pero sin suscripción la
pantalla prometía avisos, y que un fallo al activar quedaba sin atender; los dos se corrigieron, y una segunda pasada sobre ese arreglo encontró un aviso de error al
cerrar el diálogo del navegador sin elegir (corregido). Los mails los revisó un tercer agente:
sin hallazgos de peso.

**Queda abierto:** `/bienvenida` no se tocó. `docs/TRUST_SYSTEM.md` («La decisión», punto 1)
todavía dice que la verificación es opcional, de antes del 2026-11-27: va con el repaso de docs
que se contradicen. El plazo de revisión del documento no se promete en ningún lado hasta que el
equipo decida cuál puede cumplir.
