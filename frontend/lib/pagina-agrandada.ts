/**
 * La página está agrandada con dos dedos. Ahí arrastrar es mover la vista: los
 * gestos propios (pasar la hoja, tirar para actualizar) no arrancan.
 */
export function paginaAgrandada(): boolean {
  return (window.visualViewport?.scale ?? 1) > 1.01;
}
