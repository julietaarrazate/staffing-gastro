/**
 * Achica una foto en el navegador antes de subirla (DNI y selfie): una foto de
 * celular pesa 4-10 MB y casi todo es resolución que nadie va a mirar. Lado
 * mayor 1600 px (alcanza para leer un DNI) y JPEG calidad 0,85. Al re-codificar
 * también se pierden los metadatos EXIF (ubicación, modelo del teléfono); una
 * foto que ya entra en el tope sube como está y los conserva.
 *
 * Si el navegador no puede decodificar el archivo (HEIC en un navegador que no
 * lo abre, un archivo roto) o la imagen ya entra en el tope, se devuelve el
 * mismo archivo: nunca se bloquea la subida por esto.
 */
export const MAX_SIDE_PX = 1600;
export const JPEG_QUALITY = 0.85;

export function targetSize(w: number, h: number, maxSide = MAX_SIDE_PX): { w: number; h: number } {
  const big = Math.max(w, h);
  if (big <= maxSide) return { w, h };
  const k = maxSide / big;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

export async function shrinkImage(file: File, maxSide = MAX_SIDE_PX): Promise<File> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return file;
  try {
    // Se respeta la orientación que guardó la cámara: un DNI sacado con el
    // celular de costado no tiene que subir rotado.
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const { w, h } = targetSize(bmp.width, bmp.height, maxSide);
    if (w === bmp.width && h === bmp.height) {
      bmp.close?.();
      return file;
    }
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bmp.close?.();
      return file;
    }
    ctx.imageSmoothingQuality = "high"; // el texto del DNI tiene que seguir legible
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
    );
    if (!blob || blob.size >= file.size) return file;
    const name = file.name.replace(/\.[^./\\]+$/, "") || "foto";
    return new File([blob], `${name}.jpg`, { type: "image/jpeg" });
  } catch {
    return file;
  }
}
