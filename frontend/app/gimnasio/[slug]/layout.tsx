import { Figtree } from "next/font/google";
import "./tienda.css";

const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"] });

/** Base visual de la tienda del gimnasio: fuente y estilos propios (tienda.css). Nada de esto sale de /gimnasio. */
export default function LayoutTiendaGimnasio({ children }: { children: React.ReactNode }) {
  return <div className={figtree.variable}>{children}</div>;
}
