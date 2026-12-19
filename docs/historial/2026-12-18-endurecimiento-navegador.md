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
- **El navegador sólo muestra imágenes propias y de Cloudinary** (CSP `img-src` en
  `next.config.ts`; antes aceptaba cualquier sitio `https`).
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

- **Dos imágenes de demostración dejan de verse:** al cerrar `img-src` se consultó la base de
  producción (2026-12-18): todas las fotos, logos y portadas son de Cloudinary salvo un logo y una
  foto de perfil de datos de demostración, alojados en otros sitios. Limpiar esas dos filas queda
  a decisión de quien lleva la cuenta.
- **`autoDeployTrigger: checksPass` no se activó:** el CI no corre sobre `main` después del
  merge, así que Render no desplegaría nunca. El resguardo real es proteger `main` en GitHub
  (trámite de la dueña del repositorio).
- `CLAUDE.md` dice «repo privado» (sección Git y cierre de PR) y «el repo es público» (sección
  No hacer): decisión de la dueña, no se tocó.
