import AnaliticaTienda from "@/components/analitica-tienda";
import MonitoreoTienda from "@/components/monitoreo-tienda";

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
