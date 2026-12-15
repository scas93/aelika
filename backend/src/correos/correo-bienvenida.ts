/** Correo «Tu tienda está lista», que se manda una sola vez al publicar por primera vez. */
export interface DatosBienvenida {
  nombre: string;
  /** Liga pública completa. */
  url: string;
  panelUrl: string | null;
  /** null = sin prueba gratis: no se menciona ninguna. */
  prueba: { dias: number; termina: Date } | null;
}

const escapar = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

export const fechaLarga = (fecha: Date) =>
  new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'America/Mexico_City',
  }).format(fecha);

export function armarCorreoBienvenida(d: DatosBienvenida) {
  const nombre = d.nombre.trim().split(/\s+/)[0];
  const titulo = nombre
    ? `Tu tienda está lista, ${nombre}`
    : 'Tu tienda está lista';
  const liga = d.url.replace(/^https?:\/\//, '');
  const intro =
    'Ya puedes recibir pedidos. Comparte tu liga o imprime tu código QR y ponlo en tu mostrador.';
  const prueba = d.prueba
    ? `Tu prueba gratis dura ${d.prueba.dias} días y termina el ${fechaLarga(d.prueba.termina)}. No te pedimos tarjeta.`
    : null;
  const pie = 'Aelika · El mostrador digital de tu negocio';
  const texto = [
    titulo,
    intro,
    liga,
    `Ver mi tienda: ${d.url}`,
    prueba,
    d.panelUrl && `Entrar a mi panel: ${d.panelUrl}`,
    pie,
  ]
    .filter(Boolean)
    .join('\n\n');
  const p = 'margin:24px 0 0;font-size:15px;line-height:1.55;color:#3A3A4A';
  const html = `<!doctype html><html lang="es"><body style="margin:0;padding:24px 12px;background:#F6F6F9;font-family:Arial,Helvetica,sans-serif;color:#0B0B14">
<div style="display:none;max-height:0;overflow:hidden">Comparte tu liga y empieza a recibir pedidos.</div>
<div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E2EA;border-radius:20px;padding:40px 32px">
<div style="font-size:24px;font-weight:bold;margin-bottom:24px">aelika</div>
<h1 style="margin:0 0 12px;font-size:26px;line-height:1.25">${escapar(titulo)}</h1>
<p style="margin:0 0 20px;font-size:16px;line-height:1.55;color:#3A3A4A">${escapar(intro)}</p>
<div style="background:#F1F1F6;border-radius:12px;padding:16px 20px;margin:0 0 24px;font-size:18px;font-weight:bold;word-break:break-all">${escapar(liga)}</div>
<a href="${escapar(d.url)}" style="display:inline-block;background:#0B0B14;color:#FFFFFF;font-size:16px;font-weight:bold;line-height:52px;padding:0 28px;border-radius:999px;text-decoration:none">Ver mi tienda</a>
${prueba ? `<p style="${p}">${escapar(prueba)}</p>` : ''}
${d.panelUrl ? `<p style="margin:12px 0 0;font-size:15px"><a href="${escapar(d.panelUrl)}" style="color:#0B0B14;font-weight:bold">Entrar a mi panel</a></p>` : ''}
</div>
<p style="margin:20px 0 0;font-size:12px;color:#4B4B5C;text-align:center">${pie}</p>
</body></html>`;
  return { asunto: 'Tu tienda está lista', html, texto };
}
