/** El pin del local en el mapa: lo usan el buscador de direcciones y el mapa chico de «Para validar». */
export default function PinDeLocal() {
  return (
    <svg
      width="34"
      height="44"
      viewBox="0 0 34 44"
      aria-hidden
      className="drop-shadow-[0_6px_10px_rgba(17,17,17,0.35)]"
    >
      <path
        d="M17 0C7.6 0 0 7.6 0 17c0 12.2 17 27 17 27s17-14.8 17-27C34 7.6 26.4 0 17 0z"
        fill="var(--color-primary)"
      />
      <circle cx="17" cy="17" r="6.5" fill="white" />
    </svg>
  );
}
