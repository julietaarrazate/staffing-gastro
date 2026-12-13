/**
 * El fondo fijo de la landing «Pase»: la foto del riel de comandas queda
 * quieta detrás de toda la página, apagada y apenas fuera de foco, como
 * ambiente. Se ve en el inicio y vuelve a aparecer en el cierre; las
 * secciones del medio la tapan. Son dos cuadros de la misma escena que se
 * funden ida y vuelta (sale una comanda y vuelve) y respiran apenas; con
 * «reducir movimiento» queda el primero, quieto.
 *
 * Las dos imágenes se generaron para la landing (sin personas ni marcas) y
 * están en `public/landing/pase/`.
 */
export default function Fondo() {
  const foto = "absolute inset-0 size-full object-cover object-[78%_center]";
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-0 h-[100lvh] overflow-hidden bg-pase-fondo">
      <div className="pase-fondo-respira absolute inset-0 blur-[2px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/landing/pase/riel-1.webp" alt="" width={1672} height={941} fetchPriority="high" className={foto} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/landing/pase/riel-2.webp" alt="" width={1671} height={941} loading="lazy" decoding="async" className={`${foto} pase-fondo-funde`} />
      </div>
      <div className="absolute inset-0 bg-black/55" />
    </div>
  );
}
