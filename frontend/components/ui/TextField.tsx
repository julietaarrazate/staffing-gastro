"use client";

import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { EyeIcon, EyeOffIcon } from "@/components/icons";

/** Input de texto del Design System, con label y touch target alto. */
export default function TextField({
  label,
  ariaLabel,
  name,
  value,
  onChange,
  onBlur,
  type = "text",
  autoComplete,
  placeholder,
  required = false,
  leftIcon,
  inputMode,
  min,
  max,
  step,
  minLength,
  maxLength,
  error,
  className,
}: {
  label?: string;
  /** Nombre para lectores de pantalla cuando el rótulo visible va aparte
   *  (un encabezado que no es `<label>`). */
  ariaLabel?: string;
  /** Nombre del campo: identifica el input para autofill/gestores de
   *  contraseña y para lectura de formularios nativos. */
  name?: string;
  value: string | number;
  onChange: (value: string) => void;
  /** Al salir del campo: para revisar lo escrito recién cuando la persona
   *  terminó (la sugerencia de un mail mal escrito), no mientras tipea. */
  onBlur?: () => void;
  type?: string;
  /** Pista de autocompletado (`"email"`, `"current-password"`,
   *  `"new-password"`, `"name"`, etc.) — sin esto el navegador y los
   *  gestores de contraseña no pueden ofrecer autofill en el campo. */
  autoComplete?: string;
  placeholder?: string;
  required?: boolean;
  leftIcon?: ReactNode;
  inputMode?: "text" | "numeric" | "decimal" | "email" | "tel";
  /** Número, o `AAAA-MM-DD` en un campo `type="date"`. */
  min?: number | string;
  max?: number | string;
  step?: number;
  minLength?: number;
  maxLength?: number;
  /** Mensaje de error del campo: conecta `aria-describedby`/`aria-invalid`
   *  con el `<input>` y se anuncia a lectores de pantalla (`role="alert"`).
   *  Hallazgo F4 de la auditoría de producto/UI 2026-08-09 — antes ningún
   *  campo del repo tenía esto, los errores de formulario eran un `<p>`
   *  suelto sin asociación programática con ningún input específico. */
  error?: string;
  className?: string;
}) {
  // Ver la contraseña que se está escribiendo. Sin esto, en un teclado de
  // celular es facilísimo equivocarse y no hay forma de darse cuenta: se
  // escribe a ciegas y el error recién aparece al enviar el formulario.
  const [reveal, setReveal] = useState(false);
  const isPassword = type === "password";
  const inputType = isPassword && reveal ? "text" : type;
  const errorId = useId();
  // Códigos, contraseñas y usernames no se benefician del corrector — y en
  // password activamente lo entorpece (subraya cada tecleo).
  const noSpellCheck = isPassword || type === "email" || type === "tel";

  return (
    <label className={cn("flex flex-col gap-1.5", className)}>
      {label && <span className="text-sm font-semibold text-ink/70">{label}</span>}
      <span className="relative flex items-center">
        {leftIcon && (
          <span className="pointer-events-none absolute left-3.5 text-ink-mute">{leftIcon}</span>
        )}
        <input
          type={inputType}
          name={name}
          aria-label={ariaLabel}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          placeholder={placeholder}
          required={required}
          inputMode={inputMode}
          autoComplete={autoComplete}
          spellCheck={noSpellCheck ? false : undefined}
          min={min}
          max={max}
          step={step}
          minLength={minLength}
          maxLength={maxLength}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={cn(
            "campo min-h-[48px] w-full rounded-[var(--radius-input)] bg-surface px-4 text-body text-ink outline-none ring-1 ring-line transition",
            Boolean(leftIcon) && "pl-11",
            isPassword && "pr-12",
            error && "ring-2 ring-danger"
          )}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setReveal((v) => !v)}
            aria-label={reveal ? "Ocultar contraseña" : "Mostrar contraseña"}
            aria-pressed={reveal}
            className="absolute right-2 flex h-10 w-10 items-center justify-center rounded-full text-ink-mute transition active:scale-90"
          >
            {reveal ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
          </button>
        )}
      </span>
      {error && (
        <span id={errorId} role="alert" className="text-sm text-danger-text">
          {error}
        </span>
      )}
    </label>
  );
}
