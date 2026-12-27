# Lo privado sale del repositorio público

**Pedido:** Julieta (2026-12-26): «fijate que no haya nada que comprometa» y, sobre la
propuesta sin decidir, «mandalos a privado». El repositorio volvió a ser público el 26/12 a
la noche.

**Qué cambió:**
- `docs/planning/PROPUESTA_COBERTURA_URGENTE.md` queda como puntero. La propuesta (sin
  decidir) pasó al repositorio privado `julietaarrazate/oido-privado`.
- En `docs/historial/2026-10-15-etapa3-prendida.md` se sacó una dirección de correo personal;
  ahora dice «la cuenta personal de Julieta».

**Cómo se miró:** se contaron, sin mostrarlas, las direcciones de correo personales, los
teléfonos y los CUIT en el código y en los documentos; lo que quedó son datos inventados de
las pruebas. Las claves las busca `gitleaks` en todo el historial en cada subida (workflow
`Security`).

**Lo que no se puede deshacer:** las versiones anteriores de esos archivos siguen en el
historial de git. No se reescribe el historial.

**Sin mirar:** `docs/audits/`, `docs/mockups/` y `marketing/` (la sesión tiene bloqueada su
lectura).

**Queda abierto:** nada.
