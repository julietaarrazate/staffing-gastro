/**
 * El aviso de la apertura (2026-12-12), debajo de los botones del inicio y
 * del cierre: la landing mostraba un servicio en marcha y todavía no hay
 * turnos publicados (crítica de la landing, F3). Texto decidido por Julieta.
 * Sin fecha ni tiempos: cuando haya fecha de apertura, va acá y en
 * `preguntas.ts`. En azul hondo, no en ámbar (el ámbar es de la acción).
 */
export default function AvisoApertura({ className }: { className?: string }) {
  return (
    <p className={className ? `landing-aviso ${className}` : "landing-aviso"}>
      <b>Abrimos primero en Palermo.</b> Dejá tu perfil y te avisamos.
    </p>
  );
}
