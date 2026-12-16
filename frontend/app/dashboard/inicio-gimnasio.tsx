"use client";

import Card from "./_components/Card";

/** Inicio de un gimnasio. Etapa 0: todavía no hay funciones (ver docs/gimnasio.md). */
export default function InicioGimnasio() {
  return (
    <Card className="flex flex-col gap-2" padding={24}>
      <p className="text-sm font-semibold text-admin-ink">Tu panel de gimnasio está en preparación.</p>
      <p className="text-sm text-admin-ink-soft">Aquí vas a ver tus clases, socios y paquetes conforme los vayamos habilitando.</p>
    </Card>
  );
}
