import { iniciales } from "@/lib/marca";

/** Logo del negocio en círculo; sin logo, sus iniciales sobre el color de la marca (si `mostrarIniciales`). */
export default function LogoNegocio({
  nombre,
  logoUrl,
  mostrarIniciales,
  className = "",
}: {
  nombre: string;
  logoUrl: string | null;
  mostrarIniciales: boolean;
  className?: string;
}) {
  if (logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- URL del negocio (R2 o externa)
    return <img src={logoUrl} alt="" className={`shrink-0 rounded-full object-cover ${className}`} />;
  }
  if (!mostrarIniciales) return null;
  return (
    <span aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-full bg-marca font-extrabold text-marca-texto ${className}`}>
      {iniciales(nombre)}
    </span>
  );
}
