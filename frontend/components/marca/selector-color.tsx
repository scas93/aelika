import { IconCheck } from "@tabler/icons-react";
import { COLORES_MARCA, type ColorMarca } from "@/lib/marca";

/** Los cuatro colores de la marca. `disabled` para quien solo puede verlos. */
export default function SelectorColor({ valor, onChange, disabled = false }: { valor: ColorMarca; onChange: (c: ColorMarca) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Color principal" className="flex flex-wrap gap-4">
      {COLORES_MARCA.map((c) => (
        <label key={c.value} data-marca={c.value} data-claro="" className={`flex min-w-14 flex-col items-center gap-1.5 text-[13px] font-semibold ${disabled ? "" : "cursor-pointer"}`}>
          <input type="radio" name="color-marca" aria-label={c.nombre} className="peer sr-only" disabled={disabled} checked={valor === c.value} onChange={() => onChange(c.value)} />
          <span
            aria-hidden="true"
            className={`flex size-10 items-center justify-center rounded-full peer-checked:ring-2 peer-checked:ring-[#0b0b14] peer-checked:ring-offset-[3px] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-8 peer-focus-visible:outline-[#2f6bff] ${
              // Tinta se muestra en su tono de la paleta; en la tienda conserva el negro de siempre.
              c.value === "TINTA" ? "bg-[#0b0b14] text-white" : "bg-marca text-marca-texto"
            }`}
          >
            {valor === c.value && <IconCheck size={20} stroke={3} />}
          </span>
          {c.nombre}
        </label>
      ))}
    </div>
  );
}
