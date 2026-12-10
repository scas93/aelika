import AnaliticaTienda from "@/components/analitica-tienda";

export default function TiendaLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <AnaliticaTienda />
      {children}
    </>
  );
}
