import type { Metadata } from "next";
import AnaliticaTienda from "@/components/analitica-tienda";
import MonitoreoTienda from "@/components/monitoreo-tienda";
import { tiendaEnBorrador } from "@/lib/tienda-borrador";

// Una tienda en borrador no debe indexarse. Solo se marca ese caso: las tiendas publicadas no cambian (sin tocar sitemap ni robots).
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  return (await tiendaEnBorrador(slug)) ? { robots: { index: false, follow: false } } : {};
}

export default function TiendaLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <MonitoreoTienda>
      <AnaliticaTienda />
      {children}
    </MonitoreoTienda>
  );
}
