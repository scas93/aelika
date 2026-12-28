"use client";

import { useRef, type ClipboardEvent, type KeyboardEvent } from "react";

export const CASILLAS = 6;
export const codigoVacio = () => Array<string>(CASILLAS).fill("");

const soloDigitos = (texto: string) => texto.replace(/\D/g, "");

/**
 * El código en 6 casillas. Sin `maxLength`: el autocompletado del teléfono escribe el código entero en la casilla con foco y
 * se reparte aquí (igual que al pegarlo).
 */
export function CasillasCodigo({
  digitos,
  onCambio,
  error,
  bloqueadas,
}: {
  digitos: string[];
  onCambio: (digitos: string[]) => void;
  error?: boolean;
  bloqueadas?: boolean;
}) {
  const casillas = useRef<(HTMLInputElement | null)[]>([]);
  const enfocar = (i: number) => casillas.current[Math.min(Math.max(i, 0), CASILLAS - 1)]?.focus();

  /** Escribe desde la casilla `i`; un código completo empieza siempre en la primera. */
  function repartir(i: number, nuevos: string) {
    const desde = nuevos.length >= CASILLAS ? 0 : i;
    const copia = [...digitos];
    for (let n = 0; n < nuevos.length && desde + n < CASILLAS; n++) copia[desde + n] = nuevos[n];
    onCambio(copia);
    enfocar(desde + nuevos.length);
  }

  function escribir(i: number, valor: string) {
    let nuevos = soloDigitos(valor);
    // Tecleó sobre una casilla llena sin que estuviera seleccionada: vale solo lo nuevo.
    if (nuevos.length === 2 && digitos[i]) nuevos = nuevos[0] === digitos[i] ? nuevos[1] : nuevos[0];
    if (nuevos) repartir(i, nuevos);
    else onCambio(digitos.map((d, n) => (n === i ? "" : d)));
  }

  function tecla(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !digitos[i] && i > 0) {
      e.preventDefault();
      onCambio(digitos.map((d, n) => (n === i - 1 ? "" : d)));
      enfocar(i - 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      enfocar(i - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      enfocar(i + 1);
    } else if (e.key === digitos[i] && !e.metaKey && !e.ctrlKey) {
      // Repetir el mismo dígito no cambia el valor (no hay `change`): se avanza a mano.
      e.preventDefault();
      enfocar(i + 1);
    }
  }

  function pegar(i: number, e: ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const nuevos = soloDigitos(e.clipboardData.getData("text"));
    if (nuevos) repartir(i, nuevos);
  }

  return (
    <div role="group" aria-label="Código de 6 dígitos" className={`gym-otp ${error ? "gym-otp--error" : ""}`}>
      {digitos.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            casillas.current[i] = el;
          }}
          aria-label={`Dígito ${i + 1}`}
          aria-invalid={error || undefined}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          autoFocus={i === 0 && !bloqueadas}
          disabled={bloqueadas}
          value={d}
          onChange={(e) => escribir(i, e.target.value)}
          onKeyDown={(e) => tecla(i, e)}
          onPaste={(e) => pegar(i, e)}
          onFocus={(e) => e.target.select()}
        />
      ))}
    </div>
  );
}
