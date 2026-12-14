import { crc32, deflateSync } from 'zlib';
import { MAX_LOGO_BYTES, validarLogo } from './logo-image';

const bloque = (tipo: string, datos: Buffer) => {
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'latin1'), datos]);
  const b = Buffer.alloc(cuerpo.length + 8);
  b.writeUInt32BE(datos.length, 0);
  cuerpo.copy(b, 4);
  b.writeUInt32BE(crc32(cuerpo), b.length - 4);
  return b;
};
const firma = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ihdr = (ancho: number, alto: number) => {
  const d = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, 0]);
  d.writeUInt32BE(ancho, 0);
  d.writeUInt32BE(alto, 4);
  return bloque('IHDR', d);
};
const png = ({
  ancho = 2,
  alto = 2,
  datos = deflateSync(Buffer.alloc((1 + ancho * 3) * alto)),
} = {}) =>
  Buffer.concat([
    firma,
    ihdr(ancho, alto),
    bloque('IDAT', datos),
    bloque('IEND', Buffer.alloc(0)),
  ]);

const segmento = (marca: number, datos: number[]) =>
  Buffer.from([0xff, marca, 0, datos.length + 2, ...datos]);
const jpg = (fin = true) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segmento(0xdb, [0, ...Array<number>(64).fill(1)]),
    segmento(0xc0, [8, 0, 1, 0, 1, 1, 1, 0x11, 0]),
    segmento(0xda, [1, 1, 0, 0, 63, 0]),
    Buffer.from([0x12, 0x34]),
    Buffer.from(fin ? [0xff, 0xd9] : []),
  ]);

const rechaza = (buffer: Buffer) =>
  expect(() => validarLogo({ buffer })).toThrow();

describe('validarLogo', () => {
  it('acepta PNG y JPG', () => {
    expect(validarLogo({ buffer: png() })).toEqual({
      ext: 'png',
      mime: 'image/png',
    });
    expect(validarLogo({ buffer: jpg() })).toEqual({
      ext: 'jpg',
      mime: 'image/jpeg',
    });
  });

  it('rechaza otros formatos, aunque digan llamarse PNG', () => {
    rechaza(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100)])); // ejecutable
    rechaza(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'));
    rechaza(Buffer.from('GIF89a..........'));
    rechaza(Buffer.from('RIFF0000WEBPVP8 '));
  });

  it('rechaza archivos corruptos: solo la firma, truncados, CRC o datos alterados', () => {
    rechaza(Buffer.concat([firma, Buffer.alloc(100)]));
    rechaza(png().subarray(0, 40));
    const alterado = Buffer.from(png());
    alterado[20] ^= 0xff;
    rechaza(alterado);
    rechaza(png({ datos: Buffer.from('no es zlib') }));
    rechaza(png({ datos: deflateSync(Buffer.alloc(3)) }));
    rechaza(Buffer.from([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0]));
    rechaza(jpg(false));
  });

  it('rechaza por peso o por medidas, con un mensaje claro', () => {
    expect(() =>
      validarLogo({ buffer: Buffer.alloc(MAX_LOGO_BYTES + 1) }),
    ).toThrow(/5 MB/);
    expect(() =>
      validarLogo({
        buffer: png({ ancho: 6000, alto: 6000, datos: Buffer.alloc(1) }),
      }),
    ).toThrow(/5000 × 5000/);
    expect(() => validarLogo(undefined)).toThrow(/PNG o JPG/);
  });
});
