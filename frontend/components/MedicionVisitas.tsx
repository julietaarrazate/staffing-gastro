import Script from "next/script";

/**
 * Medición de visitas con Cloudflare Web Analytics: cuenta visitas, páginas y
 * de dónde llegan, de forma agregada y sin cookies (ver /privacidad).
 *
 * Normalmente no hace falta: Cloudflare inyecta su script en el borde cuando
 * se activa Web Analytics para el dominio. Este componente es el plan B, por
 * si esa inyección no llega a las páginas: sólo carga el script cuando está
 * `NEXT_PUBLIC_CF_ANALYTICS_TOKEN` (la etiqueta pública del sitio, no es un
 * secreto). No usar las dos formas a la vez: contaría doble.
 */
export default function MedicionVisitas() {
  const token = process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN;
  if (!token) return null;
  return (
    <Script
      src="https://static.cloudflareinsights.com/beacon.min.js"
      strategy="afterInteractive"
      data-cf-beacon={JSON.stringify({ token })}
    />
  );
}
