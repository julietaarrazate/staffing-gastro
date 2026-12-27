# «Editar perfil» de quien trabaja, por partes

**Pedido:** Julieta (2026-12-26): que la pantalla deje de ser una planilla larga
y pase a partes que se abren de a una (criterio de
[`hecha-a-mano.md`](../design-system/hecha-a-mano.md)).

**Qué cambió:** se ve un resumen con un renglón por parte (Zona, Oficio, Sobre
mí, Idiomas y certificaciones, CV) que dice lo cargado o lo que falta, con una
marca. Tocar un renglón abre sólo esos campos, con su «Guardar»: hoja que sube
en el celular, cartel centrado desde 768 px. «Disponible» sigue a la vista y
ahora se guarda al tocarlo (ya no hay un botón general). Lo escrito sin guardar
se conserva y el renglón lo avisa. Los puestos llevan esquina de botón y tilde,
también en la bienvenida (mismo componente). Sólo pantalla: el servidor y lo que
se le manda no cambian.

Código: `frontend/components/WorkerProfileForm.tsx`,
`frontend/lib/perfil-partes.ts`, `frontend/lib/borrador-perfil.ts`,
`frontend/components/profile/ParteAbierta.tsx`,
`frontend/components/worker/SelectorPuestos.tsx`, `ui/Modal` (`conCruz`,
`ancha`), `CvUpload` (`sinTitulo`, `onSubiendo`), `app/profile/edit`,
`app/bienvenida`.

**Por qué así:**

- Cada parte manda sólo lo que la persona tocó, con `saveProfilePart`, igual que
  antes; los guardados van de a uno para que no se pisen.
- El borrador de texto va en `sessionStorage`, atado a la cuenta. El del CV
  queda sólo en memoria: el nombre del archivo no se escribe en el navegador.
- Los renglones de «Sobre mí», idiomas y CV llevan `ph-no-capture`: antes esos
  datos sólo estaban en campos, que la grabación de sesiones tapa.
- Mientras sube un archivo no se puede tocar «Guardar».
- No se escribe la fecha del CV porque el servidor no la manda.

**Correcciones de la revisión (mismo día):**

- Lo ya guardado podía quedar como borrador «sin guardar» y pisar después un
  cambio hecho por otro lado. Ahora el borrador se compara por contenido, se
  borra del navegador apenas el servidor responde (aunque la pantalla ya no
  esté) y al cargar se descarta el que coincide con el servidor. La fila de
  guardados es del módulo: al volver a la pantalla se espera al que viaja.
- Si un guardado o la subida del CV fallan con la hoja cerrada, el renglón lo
  dice y lo escrito sigue ahí.
- Sin perfil todavía, «Disponible» no se puede tocar mientras viaja el primer
  guardado (antes el toque se revertía solo).

**Segunda revisión:**

- Los guardados y la lectura se cortan a los 12 s. La pantalla espera 3 s el
  guardado que viaja y si no, carga igual y se vuelve a leer cuando termina. La
  fila es de cada cuenta. Si el primer guardado no contesta, antes de reintentar
  se pregunta si el perfil ya se creó.
- Un CV elegido mientras viaja un guardado sin cambios ya no se descarta.
- El renglón dice «Guardando…», y la falla de un guardado de texto se sigue
  viendo al volver a la pantalla. El aviso al lector de pantalla salió del botón.

**Tercera revisión (el primer alta):**

- Si el alta contesta 409 porque el perfil ya existe, se sigue guardando sobre
  él en vez de repetir el alta.
- «Disponible» apagado después de un alta cortada viaja con el reintento.
- Tras un corte por tiempo se relee una vez: si el servidor ya tiene lo que se
  mandó, se da por guardado.

**Cuarta revisión:** la relectura tras un corte compara con lo que de verdad se
mandó, «Disponible» incluido.

**Queda abierto:** el avance del perfil («4 de 5 partes», porcentaje) es una
idea sin decidir y no se hizo.
