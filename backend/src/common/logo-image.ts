import { BadRequestException } from '@nestjs/common';
import { crc32, inflateSync } from 'zlib';
import { MAX_IMAGEN_BYTES, detectarImagen } from '../products/product-image';

/** Mismo límite de peso que las fotos de producto. */
export const MAX_LOGO_BYTES = MAX_IMAGEN_BYTES;
/** Tope de píxeles: un archivo pequeño puede describir una imagen enorme. */
const MAX_PIXELES = 25_000_000;

export const MSG_LOGO_INVALIDO =
  'Ese archivo no es una imagen válida. Sube un PNG o JPG de hasta 5 MB.';
const MSG_LOGO_MEDIDAS =
  'La imagen mide demasiado. Sube una de hasta 5000 × 5000 píxeles.';

const invalido = () => new BadRequestException(MSG_LOGO_INVALIDO);

function revisarMedidas(ancho: number, alto: number) {
  if (!ancho || !alto) throw invalido();
  if (ancho * alto > MAX_PIXELES)
    throw new BadRequestException(MSG_LOGO_MEDIDAS);
}

/** Recorre los bloques del PNG (con su CRC) y descomprime los datos: un archivo truncado o rellenado no pasa. */
function revisarPng(buf: Buffer) {
  let pos = 8;
  let cabecera: {
    ancho: number;
    alto: number;
    bits: number;
    color: number;
    entrelazado: number;
  } | null = null;
  const datos: Buffer[] = [];
  let fin = false;

  while (pos + 12 <= buf.length && !fin) {
    const largo = buf.readUInt32BE(pos);
    const limite = pos + 12 + largo;
    if (limite > buf.length) throw invalido();
    const tipo = buf.toString('latin1', pos + 4, pos + 8);
    if (
      crc32(buf.subarray(pos + 4, pos + 8 + largo)) !==
      buf.readUInt32BE(limite - 4)
    )
      throw invalido();
    const cuerpo = buf.subarray(pos + 8, pos + 8 + largo);
    if (!cabecera) {
      if (tipo !== 'IHDR' || largo !== 13) throw invalido();
      cabecera = {
        ancho: cuerpo.readUInt32BE(0),
        alto: cuerpo.readUInt32BE(4),
        bits: cuerpo[8],
        color: cuerpo[9],
        entrelazado: cuerpo[12],
      };
      revisarMedidas(cabecera.ancho, cabecera.alto);
    } else if (tipo === 'IDAT') datos.push(cuerpo);
    else if (tipo === 'IEND') fin = true;
    pos = limite;
  }
  const canales = cabecera
    ? ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[
        cabecera.color
      ]
    : undefined;
  if (
    !fin ||
    !cabecera ||
    !canales ||
    !datos.length ||
    ![1, 2, 4, 8, 16].includes(cabecera.bits)
  )
    throw invalido();

  const esperado =
    cabecera.alto *
    (1 + Math.ceil((cabecera.ancho * canales * cabecera.bits) / 8));
  // Entrelazado (Adam7) reparte las filas en 7 pasadas y ocupa un poco más: ahí solo se exige que descomprima.
  const exacto = cabecera.entrelazado === 0;
  let crudo: Buffer;
  try {
    crudo = inflateSync(Buffer.concat(datos), {
      maxOutputLength: exacto ? esperado : esperado + cabecera.alto * 8 + 64,
    });
  } catch {
    throw invalido();
  }
  if (exacto && crudo.length !== esperado) throw invalido();
}

/** Recorre los segmentos del JPG: necesita tablas, medidas, datos de imagen y su marca de fin. */
function revisarJpg(buf: Buffer) {
  let pos = 2;
  let conTablas = false;
  let conMedidas = false;
  while (pos + 4 <= buf.length) {
    if (buf[pos] !== 0xff) throw invalido();
    const marca = buf[pos + 1];
    if (marca === 0xff) {
      pos += 1; // relleno
      continue;
    }
    if (marca === 0x01 || (marca >= 0xd0 && marca <= 0xd7)) {
      pos += 2;
      continue;
    }
    const largo = buf.readUInt16BE(pos + 2);
    if (largo < 2 || pos + 2 + largo > buf.length) throw invalido();
    if (marca === 0xdb) conTablas = true;
    if (marca >= 0xc0 && marca <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marca)) {
      if (largo < 8) throw invalido();
      revisarMedidas(buf.readUInt16BE(pos + 7), buf.readUInt16BE(pos + 5));
      conMedidas = true;
    }
    if (marca === 0xda) {
      const final = buf.lastIndexOf(Buffer.from([0xff, 0xd9]));
      if (!conTablas || !conMedidas || final <= pos + 2 + largo)
        throw invalido();
      return;
    }
    pos += 2 + largo;
  }
  throw invalido();
}

/** Logo: solo PNG o JPG, comprobados por su contenido (el nombre y el Content-Type del cliente no cuentan). */
export function validarLogo(file: { buffer: Buffer } | undefined): {
  ext: string;
  mime: string;
} {
  if (!file?.buffer?.length)
    throw new BadRequestException('Selecciona una imagen PNG o JPG');
  if (file.buffer.length > MAX_LOGO_BYTES)
    throw new BadRequestException(
      'La imagen pesa más de 5 MB. Sube un PNG o JPG de hasta 5 MB.',
    );
  const tipo = detectarImagen(file.buffer);
  if (!tipo || tipo.ext === 'webp') throw invalido();
  if (tipo.ext === 'png') revisarPng(file.buffer);
  else revisarJpg(file.buffer);
  return tipo;
}
