# El perfil del comercio espera a que suba la imagen, y «Perfil guardado» se va con el primer cambio (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Es el L6 de la lista privada (repaso de «El comercio»).

**Qué pasaba:** en «Editar perfil» del comercio se podía tocar «Guardar cambios» mientras el
logo o la foto del local todavía subían: el perfil se guardaba sin la imagen y la pantalla decía
«Perfil guardado». Y ese cartel verde quedaba puesto aunque después se cambiara algo, encima de
datos que ya no estaban guardados.

**Qué cambió:**

- Las dos piezas de subir imagen avisan cuando empiezan y cuando terminan
  (`frontend/components/ImageUpload.tsx`, `frontend/components/CoverPhotoUpload.tsx`,
  `onUploadingChange`). Quien no lo usa no cambia.
- Mientras una imagen sube, «Guardar cambios» queda apagado y al lado dice «Esperá a que termine
  de subir la imagen.» Tampoco guarda el Enter en «Nombre del comercio»
  (`frontend/components/CompanyProfileForm.tsx`).
- «Perfil guardado» se muestra sólo mientras lo que se ve es lo que se guardó: con el primer
  cambio se va, y si el cambio se deshace vuelve.

**Pruebas:** `frontend/components/CompanyProfileForm.guardado.test.tsx` (nuevo, tres casos; los
tres fallaban con el código de antes).
