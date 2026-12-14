/** Contenido de un correo de cuenta (verificación; después bienvenida, prueba por terminar, etc.). Solo texto plano. */
export interface CorreoCuenta {
  asunto: string;
  titulo: string;
  parrafos: string[];
  /** Dato que debe verse grande (código de verificación). */
  destacado?: string;
  /** Texto pequeño al final. */
  nota?: string;
}

const escapar = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

/** Arma las tres partes (asunto, HTML, texto) con la marca de Aelika. El HTML usa estilos en línea (clientes de correo). */
export function armarCorreoCuenta(c: CorreoCuenta): {
  asunto: string;
  html: string;
  texto: string;
} {
  const texto = [
    c.titulo,
    ...c.parrafos.slice(0, 1),
    c.destacado,
    ...c.parrafos.slice(1),
    c.nota,
    '— Aelika',
  ]
    .filter(Boolean)
    .join('\n\n');
  const p = (t: string) =>
    `<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#333">${escapar(t)}</p>`;
  const html = `<!doctype html><html lang="es"><body style="margin:0;padding:24px;background:#f5f5f4;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:480px;margin:0 auto;background:#fff;border-radius:12px;padding:32px">
<div style="font-size:20px;font-weight:bold;color:#111;margin-bottom:24px">Aelika</div>
<h1 style="margin:0 0 16px;font-size:22px;color:#111">${escapar(c.titulo)}</h1>
${c.parrafos.slice(0, 1).map(p).join('')}
${c.destacado ? `<div style="margin:0 0 16px;padding:16px;background:#f5f5f4;border-radius:8px;text-align:center;font-size:34px;font-weight:bold;letter-spacing:8px;color:#111">${escapar(c.destacado)}</div>` : ''}
${c.parrafos.slice(1).map(p).join('')}
${c.nota ? `<p style="margin:24px 0 0;font-size:12px;color:#777">${escapar(c.nota)}</p>` : ''}
</div></body></html>`;
  return { asunto: c.asunto, html, texto };
}
