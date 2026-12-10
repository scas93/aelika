"use client";

import { Component, useEffect, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { activarMonitoreo, reportarError } from "@/lib/monitoreo";

// Montado solo en el layout de /tienda/[slug]. No renderiza nada propio: si la tienda truena, reporta el error y lo
// vuelve a lanzar, así la pantalla que ve el cliente es la misma de siempre.
class ReportarErrorDeRender extends Component<{ children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    reportarError(error, { paso: "tienda" });
    return { error };
  }

  render() {
    if (this.state.error) throw this.state.error;
    return this.props.children;
  }
}

export default function MonitoreoTienda({ children }: { children: ReactNode }) {
  const { slug } = useParams<{ slug: string }>();
  useEffect(() => activarMonitoreo(slug), [slug]);
  return <ReportarErrorDeRender>{children}</ReportarErrorDeRender>;
}
