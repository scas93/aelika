// BORRADOR. Texto provisional del aviso de privacidad de la tienda del gimnasio: reemplazar TEXTO con el definitivo y subir
// VERSION_AVISO en backend/src/gimnasio/tienda/tienda-config.ts.
const TEXTO: { titulo: string; parrafo: string }[] = [
  { titulo: "Qué datos pedimos", parrafo: "Tu nombre, tu teléfono y, si quieres, tu correo." },
  { titulo: "Para qué los usamos", parrafo: "Para identificarte, administrar tu paquete y tus reservaciones de clases." },
  { titulo: "Tus derechos", parrafo: "Puedes pedir en recepción que corrijan o eliminen tus datos." },
];

export default function AvisoDePrivacidad() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col gap-4 bg-white px-4 py-6 text-neutral-950">
      <p className="rounded-xl border-2 border-dashed border-amber-500 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900">
        BORRADOR: texto provisional. No es el aviso de privacidad definitivo.
      </p>
      <h1 className="text-2xl font-extrabold">Aviso de privacidad</h1>
      {TEXTO.map((s) => (
        <section key={s.titulo}>
          <h2 className="font-semibold">{s.titulo}</h2>
          <p className="text-sm text-black/70">{s.parrafo}</p>
        </section>
      ))}
    </main>
  );
}
