import { ligaTienda } from "@/lib/liga";
import type { ColorMarca } from "@/lib/marca";
import LogoNegocio from "./logo-negocio";

/** Maqueta de la tienda real (encabezado, saludo, categorías, productos y barra del carrito) con la marca elegida. */
export default function VistaPreviaTienda({ nombre, slug, logoUrl, color }: { nombre: string; slug: string; logoUrl: string | null; color: ColorMarca }) {
  return (
    <figure className="flex flex-col items-center gap-3">
      {/* Decorativa: nada de lo que hay dentro se puede usar. Siempre en modo claro (data-claro). */}
      <div
        aria-hidden="true"
        data-testid="vista-previa"
        data-marca={color}
        data-claro=""
        className="w-[262px] rounded-[44px] bg-[#1c1b25] p-2 text-[#171717] shadow-[0_24px_50px_rgba(11,11,20,0.22)]"
      >
        <div className="flex h-[520px] flex-col overflow-hidden rounded-[36px] bg-chat-bg">
          <div className="flex justify-center bg-white pt-2">
            <span className="h-5 w-20 rounded-full bg-[#0b0b14]" />
          </div>
          <div className="flex items-center gap-2 border-b border-black/10 bg-white px-3 py-2">
            <span className="text-sm text-black/60">←</span>
            <LogoNegocio nombre={nombre} logoUrl={logoUrl} mostrarIniciales className="h-8 w-8 text-[11px]" />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-[13px] font-semibold">{nombre}</span>
              <span className="truncate text-[11px] text-black/40">{ligaTienda(slug)}</span>
            </span>
          </div>
          <div className="flex flex-1 flex-col gap-2.5 p-3">
            <span className="text-[15px] font-bold">Hola, ¿qué necesitas hoy?</span>
            <span className="rounded-lg border border-black/15 bg-white px-2.5 py-1.5 text-xs text-black/40">Busca en el menú...</span>
            <span className="flex gap-1.5">
              <span className="rounded-full bg-marca px-3 py-1 text-[11px] font-semibold text-marca-texto">Favoritos</span>
              <span className="rounded-full border border-black/10 bg-black/5 px-3 py-1 text-[11px] font-medium text-black/60">Más</span>
            </span>
            <span className="grid grid-cols-2 gap-2">
              {["bg-[#e3ebff]", "bg-[#ece5ff]"].map((fondo) => (
                <span key={fondo} className="flex flex-col gap-1 rounded-xl bg-white p-1.5 shadow-sm">
                  <span className={`h-20 rounded-lg ${fondo}`} />
                  <span className="text-[11px] font-medium leading-tight">Producto de ejemplo</span>
                  <span className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold">$0.00</span>
                    <span className="flex h-6 w-6 items-center justify-center rounded-full border border-black/10 bg-marca-mas text-sm font-semibold text-marca-mas-texto">+</span>
                  </span>
                </span>
              ))}
            </span>
          </div>
          <span className="mx-auto mb-4 flex gap-3 rounded-full bg-marca px-5 py-2.5 text-xs font-semibold text-marca-texto shadow-lg">
            <span>1 artículo</span>
            <span>$0.00</span>
          </span>
        </div>
      </div>
      <figcaption className="text-center text-[13px] font-semibold text-[#4b4b5c]">Así verán tu tienda tus clientes.</figcaption>
    </figure>
  );
}
