import ExcelJS from 'exceljs';
import { usarSuite } from './helpers';
import {
  apiRol,
  crearAdminB2b,
  SEMANA_ACTUAL,
  SEMANA_PASADA,
} from './b2b-helpers';

// Excel de Históricos del panel con bloques por negocio, pedido y entrega (hojas «Pedidos» y «Entregas») + las tablas planas
// («Datos pedidos» y «Datos entregas»). Pedidos activos usa el mismo formato, con los estados al final.
describe('B2B · Excel de Históricos con bloques', () => {
  const s = usarSuite({ seed: { tipoStorefront: 'RETAIL_B2B' } });
  const dueno = () => apiRol(s.h, s.base, 'DUENO');
  const A = () => s.base.productoA.id; // Café americano $45
  const B = () => s.base.productoB.id; // Concha $30.50

  const descargar = async (qs = '') => {
    const res = await dueno()
      .get(`/pedidos-b2b/export-xlsx?vista=HISTORICOS${qs}`)
      .buffer(true)
      .parse((r, cb) => {
        const t: Buffer[] = [];
        r.on('data', (c: Buffer) => t.push(c));
        r.on('end', () => cb(null, Buffer.concat(t)));
      });
    expect(res.status).toBe(200);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(res.body);
    return libro;
  };

  const pedido = (
    negocio: string,
    tel: string,
    semanaInicio: string,
    items: unknown[],
  ) =>
    crearAdminB2b(s.h, s.base, {
      negocioNombre: negocio,
      contactoTelefono: tel,
      semanaInicio,
      items,
    });
  const dist = (productId: string, ...dias: [string, number][]) => ({
    productId,
    distribucion: dias.map(([dia, cantidad]) => ({ dia, cantidad })),
  });

  // Lee una hoja en filas tipadas: banda (solo la col 1 con texto), pedido/entrega (col 2 con fecha), producto (col 1 con sangría).
  type Fila = {
    n: number;
    v: ExcelJS.CellValue[];
    banda: boolean;
    fecha: boolean;
  };
  const texto = (v: ExcelJS.CellValue | undefined) =>
    typeof v === 'string' ? v : '';
  const leer = (hoja: ExcelJS.Worksheet): Fila[] => {
    const out: Fila[] = [];
    hoja.eachRow({ includeEmpty: false }, (row, n) => {
      if (n === 1) return;
      const v = (row.values as ExcelJS.CellValue[]).slice(1);
      out.push({
        n,
        v,
        banda: typeof v[0] === 'string' && v.slice(1).every((x) => x == null),
        fecha: v[1] instanceof Date,
      });
    });
    return out;
  };

  async function escenario() {
    // Orden de captura a propósito NO alfabético. Dos semanas.
    const zeta = await pedido('Zeta Café', '5511000010', SEMANA_PASADA, [
      dist(A(), ['LUNES', 2], ['MIERCOLES', 4]),
    ]);
    const alfa1 = await pedido('Alfa Panes', '5511000011', SEMANA_ACTUAL, [
      dist(A(), ['LUNES', 3]),
      dist(B(), ['LUNES', 2], ['VIERNES', 4]),
    ]);
    const alfa0 = await pedido('Alfa Panes', '5511000011', SEMANA_PASADA, [
      dist(B(), ['LUNES', 5]),
    ]);
    return { zeta, alfa1, alfa0 };
  }

  it('hojas: Pedidos y Entregas con bloques y, al final, «Datos pedidos» y «Datos entregas»', async () => {
    await escenario();
    const libro = await descargar();
    expect(libro.worksheets.map((h) => h.name)).toStrictEqual([
      'Pedidos',
      'Entregas',
      'Datos pedidos',
      'Datos entregas',
    ]);
    for (const nombre of ['Pedidos', 'Entregas']) {
      const hoja = libro.getWorksheet(nombre)!;
      expect(hoja.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
      expect(hoja.pageSetup).toMatchObject({
        orientation: 'landscape',
        fitToWidth: 1,
      });
      expect(hoja.getRow(1).font?.bold).toBe(true);
    }
  });

  it('Pedidos: negocios en orden alfabético con su encabezado, pedidos de la semana más reciente a la más antigua, sin columna Negocio', async () => {
    await escenario();
    const hoja = (await descargar()).getWorksheet('Pedidos')!;
    expect((hoja.getRow(1).values as string[]).slice(1)).toStrictEqual([
      'Negocio / Producto',
      'Semana (inicio)',
      'Semana (fin)',
      'Fecha de creación',
      'Entregas totales',
      'Subtotal',
      'Descuento',
      'Total',
    ]);
    const filas = leer(hoja);
    expect(filas.filter((f) => f.banda).map((f) => f.v[0])).toStrictEqual([
      'Alfa Panes',
      'Zeta Café',
    ]);
    const semanas = filas
      .filter((f) => f.fecha)
      .map((f) => (f.v[1] as Date).toISOString().slice(0, 10));
    expect(semanas).toStrictEqual([
      SEMANA_ACTUAL,
      SEMANA_PASADA,
      SEMANA_PASADA,
    ]); // Alfa (reciente, antigua), luego Zeta
  });

  it('Pedidos: debajo de cada pedido, sus productos consolidados; los montos suman el Subtotal del pedido', async () => {
    await escenario();
    const hoja = (await descargar()).getWorksheet('Pedidos')!;
    const filas = leer(hoja);
    let subtotal = 0;
    let suma = 0;
    let revisados = 0;
    const cerrar = () => {
      if (subtotal) {
        expect(Math.round(suma * 100)).toBe(Math.round(subtotal * 100));
        revisados++;
      }
    };
    const productos: Record<string, number> = {};
    for (const f of filas) {
      if (f.banda) continue;
      if (f.fecha) {
        cerrar();
        subtotal = f.v[5] as number; // Subtotal
        suma = 0;
      } else if (
        f.v[0] === 'Producto' ||
        texto(f.v[0]).startsWith('Subtotal de productos')
      ) {
        continue;
      } else if (typeof f.v[3] === 'number' && typeof f.v[5] === 'number') {
        suma += f.v[5];
        productos[`${subtotal}|${texto(f.v[0])}`] = f.v[3];
      }
    }
    cerrar();
    expect(revisados).toBe(3);
    // Alfa semana actual: Café x3 + Concha x6 (2 + 4) = 135 + 183 = 318 → los productos del pedido se suman entre sus entregas.
    expect(productos['318|Café americano']).toBe(3);
    expect(productos['318|Concha']).toBe(6);
    // Hay una fila de «Producto / Unidades / Monto» y un «Subtotal de productos» por pedido.
    expect(filas.filter((f) => f.v[0] === 'Producto')).toHaveLength(3);
    expect(
      filas.filter((f) => f.v[0] === 'Subtotal de productos'),
    ).toHaveLength(3);
  });

  it('Pedidos: un pedido cancelado sigue marcado y conserva los productos de sus entregas cerradas', async () => {
    await pedido('Aaa Vigente', '5511000013', SEMANA_PASADA, [
      dist(A(), ['LUNES', 2]),
    ]); // primero alfabéticamente, sin cancelar
    const beta = await pedido('Beta', '5511000012', SEMANA_PASADA, [
      dist(B(), ['LUNES', 5], ['MIERCOLES', 3]),
    ]);
    await s.h.prisma.detalleB2B.update({
      where: { orderId: beta.id },
      data: { minimoPiezasAplicado: 0 },
    });
    await dueno().patch(`/pedidos-b2b/${beta.id}/avanzar`).expect(200);
    const det = (await dueno().get(`/pedidos-b2b/${beta.id}`).expect(200)).body;
    await dueno()
      .patch(`/pedidos-b2b/${beta.id}/entregas/${det.entregas[0].id}/cerrar`)
      .send({ estado: 'ENTREGADA' })
      .expect(200);
    await dueno().patch(`/pedidos-b2b/${beta.id}/cancelar`).expect(200);
    const filas = leer(
      (await descargar('&cancelado=true')).getWorksheet('Pedidos')!,
    );
    const ped = filas.filter((f) => f.fecha).at(-1)!; // Beta es el último negocio
    // Cambio deliberado: las hojas con bloques ya no llevan columnas de estado; el cancelado se marca en el formato de su Total.
    const hoja = (await descargar('&cancelado=true')).getWorksheet('Pedidos')!;
    expect(hoja.getRow(ped.n).getCell(8).numFmt).toBe(
      '"$"#,##0.00" · Cancelado"',
    );
    // Un pedido vigente no lleva la marca.
    const todos = leer((await descargar()).getWorksheet('Pedidos')!);
    const vigente = (await descargar())
      .getWorksheet('Pedidos')!
      .getRow(todos.find((f) => f.fecha)!.n);
    expect(vigente.getCell(8).numFmt).not.toContain('Cancelado');
    // La tabla plana conserva el estado y los conteos.
    const plana = (await descargar('&cancelado=true')).getWorksheet(
      'Datos pedidos',
    )!;
    const cab = plana.getRow(1).values as string[];
    expect(
      plana.getRow(2).getCell(cab.indexOf('Estado del pedido')).value,
    ).toBe('Cancelado');
    const producto = filas.find((f) => f.v[0] === 'Concha');
    expect([producto?.v[3], producto?.v[5]]).toStrictEqual([5, 152.5]); // solo lo de la entrega cerrada
  });

  it('Entregas: por negocio, por entrega ordenada por fecha, con día, fecha, piezas, importe y productos que suman el importe', async () => {
    await escenario();
    const hoja = (await descargar()).getWorksheet('Entregas')!;
    const filas = leer(hoja);
    // Cambio deliberado: la hoja con bloques ya no lleva «Estado de la entrega» (sí la tabla plana «Datos entregas»).
    expect((hoja.getRow(1).values as string[]).slice(1)).toStrictEqual([
      'Día / Producto',
      'Fecha de entrega',
      'Piezas / Unidades',
      'Precio unitario',
      'Importe / Monto (antes de descuento)',
    ]);
    expect(
      (
        (await descargar()).getWorksheet('Datos entregas')!.getRow(1)
          .values as string[]
      ).includes('Estado de la entrega'),
    ).toBe(true);
    expect(
      filas
        .filter((f) => f.banda && !texto(f.v[0]).startsWith('Semana del'))
        .map((f) => f.v[0]),
    ).toStrictEqual(['Alfa Panes', 'Zeta Café']);
    // Hay dos semanas: cada pedido lleva su encabezado «Semana del …».
    expect(
      filas.filter((f) => f.banda && texto(f.v[0]).startsWith('Semana del')),
    ).toHaveLength(3);

    let importe = 0;
    let piezas = 0;
    let sumaMonto = 0;
    let sumaUnidades = 0;
    let entregas = 0;
    const cerrar = () => {
      if (entregas === 0) return;
      expect(Math.round(sumaMonto * 100)).toBe(Math.round(importe * 100));
      expect(sumaUnidades).toBe(piezas);
    };
    for (const f of filas) {
      if (f.banda) continue;
      if (f.fecha) {
        cerrar();
        entregas++;
        expect([
          'Lunes',
          'Martes',
          'Miércoles',
          'Jueves',
          'Viernes',
          'Sábado',
          'Domingo',
        ]).toContain(f.v[0]);
        piezas = f.v[2] as number;
        importe = f.v[4] as number;
        sumaMonto = 0;
        sumaUnidades = 0;
      } else if (typeof f.v[2] === 'number') {
        sumaUnidades += f.v[2];
        sumaMonto += f.v[4] as number;
      }
    }
    cerrar();
    expect(entregas).toBe(5); // Alfa actual 2 (lunes y viernes) + Alfa pasada 1 + Zeta 2
  });

  it('Entregas: con una sola semana no se repite el encabezado de semana; las entregas canceladas no se listan', async () => {
    const { alfa1 } = await escenario();
    await dueno().patch(`/pedidos-b2b/${alfa1.id}/cancelar`).expect(200);
    const filas = leer(
      (
        await descargar(
          `&desde=${SEMANA_ACTUAL}&hasta=${SEMANA_ACTUAL}&cancelado=true`,
        )
      ).getWorksheet('Entregas')!,
    );
    expect(
      filas.filter((f) => f.banda && texto(f.v[0]).startsWith('Semana del')),
    ).toHaveLength(0);
    expect(filas.filter((f) => f.fecha)).toHaveLength(0); // todas sus entregas quedaron canceladas
  });

  it('las hojas planas tienen las mismas filas y columnas de siempre (exportan lo mismo que la pantalla)', async () => {
    await escenario();
    const libro = await descargar();
    const lista = (
      await dueno().get('/pedidos-b2b?page=1&limit=100').expect(200)
    ).body.data as { negocioNombre: string }[];
    const datos = libro.getWorksheet('Datos pedidos')!;
    expect(datos.actualRowCount - 1).toBe(lista.length);
    expect((datos.getRow(1).values as string[]).slice(1, 3)).toStrictEqual([
      'Negocio',
      'Semana (inicio)',
    ]);
    expect(datos.autoFilter).toBeTruthy();
    expect(libro.getWorksheet('Datos entregas')!.actualRowCount - 1).toBe(5);
  });

  it('Pedidos activos sale con el mismo formato, con los estados al final y sus tablas planas', async () => {
    await escenario();
    const activos = new ExcelJS.Workbook();
    const res = await dueno()
      .get('/pedidos-b2b/export-xlsx')
      .buffer(true)
      .parse((r, cb) => {
        const t: Buffer[] = [];
        r.on('data', (c: Buffer) => t.push(c));
        r.on('end', () => cb(null, Buffer.concat(t)));
      });
    await activos.xlsx.load(res.body);
    expect(activos.worksheets.map((h) => h.name)).toStrictEqual([
      'Pedidos',
      'Entregas',
      'Datos pedidos',
      'Datos entregas',
    ]);
    const encabezados = (hoja: string) =>
      (activos.getWorksheet(hoja)!.getRow(1).values as string[]).slice(1);
    expect(encabezados('Pedidos').slice(-2)).toStrictEqual([
      'Estado del pedido',
      'Estado de pago',
    ]);
    expect(encabezados('Entregas').at(-1)).toBe('Estado de la entrega');
    expect(encabezados('Datos pedidos').slice(0, 2)).toStrictEqual([
      'Negocio',
      'Semana (inicio)',
    ]);
  });
});
