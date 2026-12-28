# Dos altas del mismo perfil a la vez contestan «ya existe» (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Era una sospecha del repaso de «Quien trabaja» (W11 de la lista privada); se comprobó.

**Qué pasaba:** el alta de un perfil mira si ya existe y después lo guarda. Con dos pedidos a la
vez (un doble toque en «Guardar» de la bienvenida, o la bienvenida y «Editar perfil» en dos
pestañas) los dos miraban antes de que alguno guardara: el segundo chocaba contra la base y la
persona veía un error del servidor, aunque su perfil ya estaba creado. Pasaba igual con el perfil
del comercio.

**Qué cambió:** al guardar un perfil nuevo, si la base lo rechaza porque esa cuenta ya tiene
uno, se contesta «ya existe» (409) en vez de un error del servidor
(`backend/app/modules/worker/infrastructure/repositories.py` y
`backend/app/modules/company/infrastructure/repositories.py`, `add`). La bienvenida y el perfil
de quien trabaja ya sabían qué hacer con esa respuesta: siguen como una edición
(`app/bienvenida/page.tsx`, `components/WorkerProfileForm.tsx`).

**El perfil del comercio no lo sabía** (lo encontró el revisor): mostraba «El perfil de comercio
ya existe» y volvía a intentar el alta en cada «Crear perfil», sin salida hasta recargar. Ahora
sigue como una edición y manda sólo lo que la persona cargó en esa pantalla, así lo que dejó
vacío no borra lo que ya estaba guardado (`components/CompanyProfileForm.tsx`).

**Pruebas:** `backend/tests/test_dos_altas_de_perfil_a_la_vez.py` (nuevo, uno por perfil): las dos
fallaban con el código de antes. Comprueban además que el pedido siguiente anda.
`frontend/components/CompanyProfileForm.ya-existe.test.tsx` (nuevo): el caso del comercio fallaba
con el código de antes; el otro comprueba que un error distinto se sigue mostrando.
