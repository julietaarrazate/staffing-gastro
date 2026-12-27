# Librerías al día, del servidor y de la web, con los arreglos de seguridad de Next

**Pedido:** Julieta (2026-12-27): pasar ya las dos actualizaciones de Dependabot (#961 y #962),
que esperaban al 1/1 por los minutos de GitHub. El repositorio es público y ya no gastan cupo.

**Qué cambió:**

- **Servidor (#961):** fastapi 0.168.4, uvicorn 0.58.0, python-multipart 0.0.37, anthropic 2.24.0.
- **Web (#962):** Next 16.5.3 (cierra cinco avisos de seguridad altos y tres medios), Sentry,
  lucide, MapLibre, PostHog, OpenNext para Cloudflare, Playwright, wrangler y `eslint-config-next`.
- **La miniatura para compartir:** con Next 16.5.3 el PNG sale con otro suavizado en el borde de
  las letras y `lib/og.test.ts` frenaba la #962. Se dibujó con las dos versiones: 1 % de los
  puntos distintos, ninguno por más de 36 de 255, y a la vista son iguales. Se suma la huella
  nueva y `OG_DIBUJO` no cambia, así WhatsApp y X siguen usando la misma dirección.

**Por qué en un PR y no en dos:** la suite completa corre una sola vez y las ramas de Dependabot
no se tocan. Dependabot cierra solo #961 y #962 cuando ve las versiones en `main`. Si hay que
volver atrás una sola parte, cada grupo toca archivos distintos (`backend/requirements.txt`, o
`frontend/package.json` con su lockfile).
