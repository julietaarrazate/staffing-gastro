# Endurecimiento del navegador y guía de incidentes

**Pedido:** de quien lleva la revisión previa a la beta el 2026-12-18 (la sesión no dijo si Abril
o Julieta; completar): tener mucho cuidado con lo que se pueda meter por el navegador, todo en
plan gratis.

**Qué cambió:**

- **DNI y selfie se achican en el navegador antes de subir** (`lib/image-resize.ts`, usado por
  `uploadIdentityImage`): lado mayor 1600 px, JPEG calidad 0,85; al re-codificar se pierden los
  metadatos de la foto. Si el navegador no puede decodificar el archivo (por ejemplo HEIC) o la
  imagen ya entra en el tope, se sube tal cual.
- **El token de «restablecer contraseña» y de «verificar email» sale de la barra de direcciones**
  apenas carga la pantalla (queda en estado y se limpia la URL sin recargar). Recargar muestra
  «enlace inválido, pedí uno nuevo».
- **`/admin` lleva `noindex, nofollow`** desde el HTML del servidor; `robots.txt` ya lo excluía.
- **La descripción del manifest** nombra a las dos partes (quien busca turnos y el comercio).
- **Guía nueva** [`reference/INCIDENTES.md`](../reference/INCIDENTES.md): cómo darse cuenta, qué
  mirar, cómo volver atrás, qué se apaga sin deploy, y por qué `render.yaml` sigue en
  `autoDeploy: true`.
- `TECH_DEBT.md`: el resumen de prioridades dejaba como abiertos P1, I1 y T1, ya resueltos en
  sus secciones.

**Cómo se probó:** pruebas unitarias del helper (`image-resize.test.ts`); e2e nuevo
`endurecimiento-navegador.spec.ts` (token fuera de la URL en las dos pantallas, recarga,
`noindex` en `/admin`, `robots.txt`) más los specs de acceso, ingreso, servidor ocupado y
verificación de identidad.

**Queda abierto:**

- **CSP `img-src https:` no se tocó.** No se pudo enumerar con certeza qué hosts de imagen hay en
  producción: el código sólo muestra Cloudinary y archivos propios, pero el backend no obliga a
  que `photo_url` sea de Cloudinary y la CSP misma dice que hubo fotos de demostración de otros
  hosts. Falta mirar en la base qué hosts tienen las URLs guardadas; con eso se cierra. El mapa
  (CARTO) no depende de `img-src`.
- **`autoDeployTrigger: checksPass` no se activó:** el CI no corre sobre `main` después del
  merge, así que Render no desplegaría nunca. El resguardo real es proteger `main` en GitHub
  (trámite de la dueña del repositorio).
- `CLAUDE.md` dice «repo privado» (sección Git y cierre de PR) y «el repo es público» (sección
  No hacer): decisión de la dueña, no se tocó.
