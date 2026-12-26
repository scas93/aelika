// BORRADOR. Texto provisional del aviso de privacidad de la tienda del gimnasio: reemplazar TEXTO con el definitivo y subir
// VERSION_AVISO en backend/src/gimnasio/tienda/tienda-config.ts.
const TEXTO: { titulo: string; parrafo: string }[] = [
  { titulo: "Qué datos pedimos", parrafo: "Tu nombre, tu teléfono y, si quieres, tu correo." },
  { titulo: "Para qué los usamos", parrafo: "Para identificarte, administrar tu paquete y tus reservaciones de clases." },
  { titulo: "Tus derechos", parrafo: "Puedes pedir en recepción que corrijan o eliminen tus datos." },
];

import { Aviso, SUAVE, TITULO } from "../ui";

export default function AvisoDePrivacidad() {
  return (
    <main className="gym mx-auto w-full max-w-md gap-4 px-4 py-6" data-marca="TINTA" data-claro>
      <Aviso tipo="alerta" titulo="BORRADOR: texto provisional. No es el aviso de privacidad definitivo." />
      <h1 className={TITULO}>Aviso de privacidad</h1>
      {TEXTO.map((s) => (
        <section key={s.titulo}>
          <h2 className="font-semibold">{s.titulo}</h2>
          <p className={SUAVE}>{s.parrafo}</p>
        </section>
      ))}
    </main>
  );
}
