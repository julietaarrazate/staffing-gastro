"use client";

import { useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { uploadImage } from "@/lib/cloudinary";
import { getErrorMessage } from "@/lib/errors";
import { CameraIcon } from "@/components/icons";
import SinFoto from "@/components/ui/SinFoto";
import ImageCropModal from "@/components/ImageCropModal";
import { checkPhotoFile } from "@/lib/upload-validation";

export default function ImageUpload({
  value,
  onChange,
  fallbackLabel,
  shape = "circle",
  avatar = false,
  size = 96,
  camaraSiempre = false,
  sinFoto,
  onUploadingChange,
}: {
  value: string | null;
  onChange: (url: string) => void;
  fallbackLabel: string;
  shape?: "circle" | "square";
  /** Sólo el círculo tocable, sin el botón de texto debajo: la foto ES el
   *  control. Para el hero del perfil, donde el avatar ya está y agregarle un
   *  "Subir foto" aparte era pedir dos veces lo mismo (Julieta, 2026-09: "la
   *  foto se tiene que poder subir arriba con el nombre"). */
  avatar?: boolean;
  /** Lado del círculo en px. Sólo aplica con `avatar`. */
  size?: number;
  /** La insignia de cámara también con foto («Editar perfil»). */
  camaraSiempre?: boolean;
  /** Lo que va si no hay foto, en lugar del cielo. */
  sinFoto?: React.ReactNode;
  /** Avisa cuando empieza y cuando termina una subida, para que el formulario
   *  que la contiene no se guarde con la imagen a medio subir. */
  onUploadingChange?: (subiendo: boolean) => void;
}) {
  const { token } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Foto elegida, pendiente de encuadrar antes de subirse (ver ImageCropModal).
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  // URL que falló al cargar (link roto, Cloudinary caído, red cortada). Sin
  // esto el navegador dibuja el `alt` —el nombre completo— en letra de
  // 30px adentro del círculo; igual que `Avatar`, se vuelve a la inicial.
  // Se guarda la URL y no un booleano para que una foto nueva vuelva a probar.
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);
  const showPhoto = Boolean(value) && value !== brokenSrc;

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    // Un PDF o un archivo raro no debe abrir el encuadre con una imagen rota.
    const problem = checkPhotoFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setPendingFile(file);
  }

  async function handleCropConfirm(cropped: File) {
    setPendingFile(null);
    setUploading(true);
    onUploadingChange?.(true);
    try {
      if (!token) throw new Error("Tu sesión venció. Volvé a entrar para subir la foto.");
      const url = await uploadImage(cropped, token, "profile");
      onChange(url);
    } catch (err) {
      setError(getErrorMessage(err, "No se pudo subir la imagen"));
    } finally {
      setUploading(false);
      onUploadingChange?.(false);
    }
  }

  const rounded = shape === "circle" ? "rounded-full" : "rounded-2xl";

  return (
    <div className="flex flex-col items-center gap-2">
      {/* El contenedor relativo existe para la insignia de cámara: dentro del
          botón, que recorta en círculo (`overflow-hidden`), la insignia de la
          esquina quedaba mordida por el borde y se veía como una mancha
          oscura arriba de la foto. */}
      <div className="relative">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          style={avatar ? { width: size, height: size } : undefined}
          aria-label={value ? "Cambiar foto de perfil" : "Subir foto de perfil"}
          className={`foto-subir group relative flex shrink-0 items-center justify-center overflow-hidden ${rounded} font-bold transition active:scale-95 disabled:opacity-70 ${
            avatar ? "text-3xl ring-4 ring-white/20" : "h-24 w-24 text-2xl shadow-md"
          }`}
        >
          {showPhoto && value ? (
            <img
              src={value}
              alt={fallbackLabel}
              onError={() => setBrokenSrc(value)}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
          ) : (
            // El cielo que reemplaza a la foto que falta (nunca un color liso).
            (sinFoto ?? <SinFoto nombre={fallbackLabel} />)
          )}
          {/* En celular no hay hover: con `opacity-0 group-hover:opacity-100`
              el ícono de cámara NUNCA se veía y la foto parecía no ser tocable.
              La solución es la INSIGNIA DE ESQUINA (más abajo), que va siempre
              visible haya foto o no — patrón de perfil nativo.

              Antes, sin foto, se dibujaba el ícono de cámara centrado a
              `inset-0`... ENCIMA de la inicial. Los dos glifos se pisaban y el
              resultado no se leía ni como inicial ni como cámara: en el perfil
              del trabajador, el círculo ámbar mostraba una mancha blanca en vez
              de la "J" de Julieta. Se vio comparando contra el mockup aprobado
              (`docs/design/mockups/09-hibrido-app.html`), donde el avatar
              muestra a la persona (fase L de la auditoría visual). Existía en
              las cuatro pantallas que usan este componente.

              El velo negro queda SÓLO mientras sube: ahí sí cumple su función
              —que el spinner blanco se lea sobre una foto cualquiera— y no tapa
              ninguna identidad, porque la acción está en curso. Sobre el
              gradiente de marca no resuelve nada y arruina el color: medido en
              un render limpio, el ámbar `#d97706` bajo 40% de negro sale
              `rgb(125,66,3)`, un marrón óxido (corregido en el #335). */}
          {uploading && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white">
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
            </span>
          )}
        </button>
        {/* La cámara aparece sólo cuando todavía NO hay foto: ahí invita a
            subirla. Con foto ya no suma (Julieta, 2026-09-27: "se ve el ícono de
            cámara que no debería estar"); cambiarla sigue siendo tocar la foto,
            que lo dice su `aria-label`, y fuera del hero está el "Cambiar foto"
            de texto. Antes iba siempre, con foto y sin foto. */}
        {!uploading && (camaraSiempre || !value) && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute flex h-7 w-7 items-center justify-center rounded-full ${
              camaraSiempre
                ? "-bottom-1 -right-1.5 bg-white text-[#0a0a0a] shadow-[0_2px_0_#8a8888]"
                : "bottom-0 right-0 bg-night text-white ring-2 ring-white"
            }`}
          >
            <CameraIcon size={avatar ? 13 : 14} />
          </span>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        onChange={handleFile}
        className="hidden"
      />
      {/* Con `avatar` el círculo YA es el botón (y lo dice su `aria-label`):
          repetir "Subir foto" debajo era la misma acción escrita dos veces. */}
      {!avatar && (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="text-xs font-semibold text-primary-text disabled:opacity-60"
        >
          {uploading ? "Subiendo..." : value ? "Cambiar foto" : "Subir foto"}
        </button>
      )}
      {error && <p role="alert" className="text-xs text-danger-text">{error}</p>}
      <ImageCropModal
        file={pendingFile}
        shape={shape}
        onCancel={() => setPendingFile(null)}
        onConfirm={handleCropConfirm}
      />
    </div>
  );
}
