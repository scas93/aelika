import request from 'supertest';
import { configurarB2b, seedBase } from './db';
import { expectError, expectExacto } from './exacto';
import {
  bodyCheckout,
  cederEventLoop,
  postCheckoutMixto,
  usarSuite,
} from './helpers';
import { waitForCalls } from './harness';
import { normalizar } from './normalizar';
import {
  apiRol,
  cerrarEntregasB2b,
  crearAdminB2b,
  crearPublicoB2b,
} from './b2b-helpers';

// 0b-2 · Área 14 · Reglas de notificación.
// Excepción declarada a "solo HTTP": aquí ReglaEventoPedidoService es el REAL; solo ReglaEnvioService.enviar
// (frontera con Botpress) está sustituido (fakes.reglaEnvio). El filtro se ejerce por POST /reglas/:id/disparar,
// que llama a ReglasFiltroService.evaluar — el MISMO método que usa el barrido @Cron (reglas.service.ts:201 y
// regla-barrido.service.ts:116/145). El barrido en sí (cron) no se ejecuta en los tests.
describe('Transversal · Reglas de notificación', () => {
  const s = usarSuite({
    reglasReales: true,
    seed: { tipoStorefront: 'RETAIL_B2B', b2b: {} },
  }); // Etapa 2: los pedidos B2B exigen un tenant RETAIL_B2B (mínimo 10, igual que antes)
  const dueno = () => apiRol(s.h, s.base, 'DUENO');

  const reglaBody = (extra: Record<string, unknown> = {}) => ({
    nombre: 'Aviso',
    trigger: 'EVENTO_PEDIDO',
    triggerConfig: { origen: 'ORDER', estatus: 'CONFIRMADO_SURTIENDO' },
    plantillaNombre: 'pedido_confirmado',
    plantillaIdioma: 'es_MX',
    plantillaCategoria: 'UTILITY',
    ...extra,
  });
  const reglaEsperada = (overrides: Record<string, unknown> = {}) => ({
    id: '<uuid>',
    tenantId: '<tenant>',
    nombre: 'Aviso',
    trigger: 'EVENTO_PEDIDO',
    triggerConfig: { origen: 'ORDER', estatus: 'CONFIRMADO_SURTIENDO' },
    filtro: [],
    canal: 'WHATSAPP',
    plantillaNombre: 'pedido_confirmado',
    plantillaIdioma: 'es_MX',
    plantillaCategoria: 'UTILITY',
    plantillaTexto: null,
    plantillaVariables: [],
    botonUrlValor: null,
    activa: true,
    disparadaEn: null,
    createdAt: '<iso>',
    updatedAt: '<iso>',
    ...overrides,
  });
  const et = () => ({ [s.base.tenant.id]: 'tenant' });
  const crear = async (extra: Record<string, unknown> = {}) => {
    const res = await dueno().post('/reglas', reglaBody(extra));
    if (res.status !== 201)
      throw new Error(`crear regla: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body;
  };
  const evento = (
    origen: 'ORDER' | 'PEDIDO_B2B',
    estatus: string,
    extra: Record<string, unknown> = {},
  ) =>
    crear({
      nombre: `${origen}/${estatus}`,
      triggerConfig: { origen, estatus },
      ...extra,
    });

  describe('crear regla EVENTO_PEDIDO: qué estatus acepta y rechaza por origen', () => {
    it('ORDER acepta sus 4 estatus (respuesta exacta)', async () => {
      for (const estatus of [
        'PENDIENTE_CONFIRMACION',
        'CONFIRMADO_SURTIENDO',
        'LISTO_ENTREGA',
        'DESPACHADO',
      ]) {
        const res = await dueno().post(
          '/reglas',
          reglaBody({ triggerConfig: { origen: 'ORDER', estatus } }),
        );
        expect(res.status).toBe(201);
        expectExacto(
          res.body,
          reglaEsperada({ triggerConfig: { origen: 'ORDER', estatus } }),
          et(),
        );
      }
    });

    it('PEDIDO_B2B acepta sus estatus vigentes (DESPACHADO ya no: cambio deliberado, ver abajo)', async () => {
      for (const estatus of [
        'PENDIENTE_CONFIRMACION',
        'CONFIRMADO_SURTIENDO',
      ]) {
        const res = await dueno().post(
          '/reglas',
          reglaBody({ triggerConfig: { origen: 'PEDIDO_B2B', estatus } }),
        );
        expect(res.status).toBe(201);
        expectExacto(
          res.body,
          reglaEsperada({ triggerConfig: { origen: 'PEDIDO_B2B', estatus } }),
          et(),
        );
      }
    });

    it('PEDIDO_B2B rechaza LISTO_ENTREGA (solo existe en ORDER) y ORDER rechaza un estatus inventado', async () => {
      expectError(
        await dueno().post(
          '/reglas',
          reglaBody({
            triggerConfig: { origen: 'PEDIDO_B2B', estatus: 'LISTO_ENTREGA' },
          }),
        ),
        400,
        'estatus "LISTO_ENTREGA" no es válido para origen PEDIDO_B2B (valores válidos: PENDIENTE_CONFIRMACION, CONFIRMADO_SURTIENDO, DESPACHADO).',
      );
      expectError(
        await dueno().post(
          '/reglas',
          reglaBody({ triggerConfig: { origen: 'ORDER', estatus: 'NOPE' } }),
        ),
        400,
        'estatus "NOPE" no es válido para origen ORDER (valores válidos: PENDIENTE_CONFIRMACION, CONFIRMADO_SURTIENDO, LISTO_ENTREGA, DESPACHADO).',
      );
      expect(await s.h.prisma.regla.count()).toBe(0);
    });

    it('triggerConfig incompleto, con origen inválido o con claves extra: 400', async () => {
      expectError(
        await dueno().post('/reglas', reglaBody({ triggerConfig: {} })),
        400,
        'origen must be one of the following values: ORDER, PEDIDO_B2B',
      );
      expectError(
        await dueno().post(
          '/reglas',
          reglaBody({ triggerConfig: { origen: 'RESERVA', estatus: 'X' } }),
        ),
        400,
        'origen must be one of the following values: ORDER, PEDIDO_B2B',
      );
      expectError(
        await dueno().post(
          '/reglas',
          reglaBody({
            triggerConfig: { origen: 'ORDER', estatus: 'DESPACHADO', extra: 1 },
          }),
        ),
        400,
        'property extra should not exist',
      );
    });

    describe('Despachado ya no existe para pedidos B2B', () => {
      const MSG = /El estado Despachado ya no existe para pedidos B2B/;
      const heredada = () =>
        s.h.prisma.regla.create({
          data: {
            tenantId: s.base.tenant.id,
            nombre: 'Heredada',
            trigger: 'EVENTO_PEDIDO',
            triggerConfig: { origen: 'PEDIDO_B2B', estatus: 'DESPACHADO' },
            filtro: [],
            canal: 'WHATSAPP',
            plantillaNombre: 'pedido_confirmado',
            plantillaIdioma: 'es_MX',
            plantillaCategoria: 'UTILITY',
            plantillaVariables: [],
            activa: true,
          } as any,
        });

      it('crear una regla PEDIDO_B2B con Despachado: 400 y no se guarda', async () => {
        const res = await dueno().post(
          '/reglas',
          reglaBody({
            triggerConfig: { origen: 'PEDIDO_B2B', estatus: 'DESPACHADO' },
          }),
        );
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(MSG);
        expect(await s.h.prisma.regla.count()).toBe(0);
      });

      it('actualizar una regla para que use Despachado B2B: 400; ORDER/Despachado sigue válido', async () => {
        const r = await evento('PEDIDO_B2B', 'CONFIRMADO_SURTIENDO');
        const res = await dueno()
          .patch(`/reglas/${r.id}`)
          .send({
            triggerConfig: { origen: 'PEDIDO_B2B', estatus: 'DESPACHADO' },
          });
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(MSG);
        await dueno()
          .post(
            '/reglas',
            reglaBody({
              triggerConfig: { origen: 'ORDER', estatus: 'DESPACHADO' },
            }),
          )
          .expect(201);
      });

      it('una regla heredada se lee y se desactiva, pero no se guarda con ese estado (ni se renombra ni se reactiva)', async () => {
        const h = await heredada();
        const lista = await dueno().get('/reglas').expect(200);
        expect(lista.body.map((x: any) => x.triggerConfig)).toStrictEqual([
          { origen: 'PEDIDO_B2B', estatus: 'DESPACHADO' },
        ]);
        await dueno().get(`/reglas/${h.id}`).expect(200);
        for (const cambio of [
          { nombre: 'Otro nombre' },
          { nombre: 'Otro', activa: false },
        ]) {
          const res = await dueno().patch(`/reglas/${h.id}`).send(cambio);
          expect([cambio, res.status]).toStrictEqual([cambio, 400]);
        }
        const desactivada = await dueno()
          .patch(`/reglas/${h.id}`)
          .send({ activa: false })
          .expect(200);
        expect(desactivada.body.activa).toBe(false);
        expect(
          (await dueno().patch(`/reglas/${h.id}`).send({ activa: true }))
            .status,
        ).toBe(400);
      });
    });

    it('el filtro no aplica a EVENTO_PEDIDO: se guarda como lista vacía aunque se mande', async () => {
      const res = await dueno().post(
        '/reglas',
        reglaBody({
          filtro: [
            { campo: 'TOTAL_PEDIDOS', operador: 'MAYOR_IGUAL', valor: 99 },
          ],
        }),
      );
      expect(res.status).toBe(201);
      expectExacto(res.body, reglaEsperada(), et());
    });

    it('PATCH revalida el estatus contra el origen resultante', async () => {
      const r = await evento('ORDER', 'LISTO_ENTREGA');
      expectError(
        await dueno()
          .patch(`/reglas/${r.id}`)
          .send({
            triggerConfig: { origen: 'PEDIDO_B2B', estatus: 'LISTO_ENTREGA' },
          }),
        400,
        'estatus "LISTO_ENTREGA" no es válido para origen PEDIDO_B2B (valores válidos: PENDIENTE_CONFIRMACION, CONFIRMADO_SURTIENDO, DESPACHADO).',
      );
      const ok = await dueno()
        .patch(`/reglas/${r.id}`)
        .send({
          triggerConfig: {
            origen: 'PEDIDO_B2B',
            estatus: 'CONFIRMADO_SURTIENDO',
          },
          nombre: 'Cambiada',
        });
      expect(ok.status).toBe(200);
      expectExacto(
        ok.body,
        reglaEsperada({
          nombre: 'Cambiada',
          triggerConfig: {
            origen: 'PEDIDO_B2B',
            estatus: 'CONFIRMADO_SURTIENDO',
          },
        }),
        et(),
      );
    });

    it('variables de plantilla: las de menudeo no aplican a PEDIDO_B2B; folio aplica a ambos; ninguna de pedido aplica a MANUAL', async () => {
      const menudeo = {
        plantillaVariables: [
          { posicion: 1, fuente: 'CAMPO_PEDIDO', valor: 'tipoEntrega' },
        ],
      };
      expect((await dueno().post('/reglas', reglaBody(menudeo))).status).toBe(
        201,
      );
      expectError(
        await dueno().post(
          '/reglas',
          reglaBody({
            triggerConfig: {
              origen: 'PEDIDO_B2B',
              estatus: 'CONFIRMADO_SURTIENDO',
            },
            ...menudeo,
          }),
        ),
        400,
        'La variable "Tipo de entrega" no aplica a esta Regla (Solo pedidos de menudeo).',
      );
      const folio = {
        plantillaVariables: [
          { posicion: 1, fuente: 'CAMPO_PEDIDO', valor: 'folio' },
        ],
      };
      expect(
        (
          await dueno().post(
            '/reglas',
            reglaBody({
              triggerConfig: {
                origen: 'PEDIDO_B2B',
                estatus: 'CONFIRMADO_SURTIENDO',
              },
              ...folio,
            }),
          )
        ).status,
      ).toBe(201);
      expectError(
        await dueno().post(
          '/reglas',
          reglaBody({ trigger: 'MANUAL', triggerConfig: undefined, ...folio }),
        ),
        400,
        'La variable "Folio" no aplica a esta Regla (Solo en reglas de evento de pedido).',
      );
    });
  });

  describe('GET /reglas, permisos', () => {
    it('lista y detalle con la forma exacta; 404 si no existe', async () => {
      const r = await evento('ORDER', 'DESPACHADO');
      const lista = await dueno().get('/reglas').expect(200);
      expectExacto(
        lista.body,
        [
          reglaEsperada({
            nombre: 'ORDER/DESPACHADO',
            triggerConfig: { origen: 'ORDER', estatus: 'DESPACHADO' },
          }),
        ],
        et(),
      );
      const uno = await dueno().get(`/reglas/${r.id}`).expect(200);
      expectExacto(
        uno.body,
        reglaEsperada({
          nombre: 'ORDER/DESPACHADO',
          triggerConfig: { origen: 'ORDER', estatus: 'DESPACHADO' },
        }),
        et(),
      );
      expectError(
        await dueno().get('/reglas/00000000-0000-4000-8000-000000000000'),
        404,
        'Regla no encontrada',
      );
    });

    // CAMBIO DELIBERADO (Gerente = Dueño salvo Adopción, Notificaciones y Ajustes): antes el Gerente de un tenant B2B podía leer
    // y escribir reglas (ReglasAccesoGuard); ahora Notificaciones es solo Dueño en cualquier tipo de tenant.
    it('tenant B2B: solo Dueño (lectura y escritura); Gerente y Operador 403, sin token 401', async () => {
      const msg = 'No tienes permiso para realizar esta acción';
      await apiRol(s.h, s.base, 'DUENO').get('/reglas').expect(200);
      await apiRol(s.h, s.base, 'DUENO')
        .post('/reglas', reglaBody())
        .expect(201);
      const regla = (await apiRol(s.h, s.base, 'DUENO').get('/reglas').expect(200)).body[0];
      expectError(await apiRol(s.h, s.base, 'GERENTE').get('/reglas'), 403, msg);
      expectError(await apiRol(s.h, s.base, 'GERENTE').get('/reglas/catalogo-variables'), 403, msg);
      expectError(await apiRol(s.h, s.base, 'GERENTE').get(`/reglas/${regla.id}`), 403, msg);
      expectError(await apiRol(s.h, s.base, 'GERENTE').post('/reglas', reglaBody()), 403, msg);
      expectError(await apiRol(s.h, s.base, 'GERENTE').patch(`/reglas/${regla.id}`).send({ activa: false }), 403, msg);
      expectError(await apiRol(s.h, s.base, 'GERENTE').post(`/reglas/${regla.id}/disparar`, {}), 403, msg);
      expectError(
        await apiRol(s.h, s.base, 'OPERADOR').get('/reglas'),
        403,
        msg,
      );
      expectError(
        await apiRol(s.h, s.base, 'OPERADOR').post('/reglas', reglaBody()),
        403,
        msg,
      );
      expectError(
        await request(s.h.app.getHttpServer()).get('/reglas'),
        401,
        'Unauthorized',
      );
    });
  });

  describe('coincidencia real de reglas de punta a punta (ReglaEventoPedidoService real)', () => {
    /** Argumentos con que ReglaEnvioService.enviar fue llamado, normalizados. */
    const llamada = (i: number, ids: Record<string, string>) => {
      const [tenant, cliente, regla, contexto] =
        s.h.fakes.reglaEnvio.mock.calls[i];
      return normalizar(
        {
          tenantId: tenant.id,
          cliente: {
            id: cliente.id,
            canal: cliente.canal,
            telefono: cliente.telefono,
          },
          regla: { id: regla.id, nombre: regla.nombre },
          contexto,
        },
        { [s.base.tenant.id]: 'tenant', ...ids },
      );
    };

    it('cada regla se dispara solo con su origen + estatus, con el contexto correcto por tipo; PENDIENTE_CONFIRMACION dispara al crear un pedido de menudeo (no uno B2B); inactivas y de otro tenant no', async () => {
      const R1 = await evento('ORDER', 'CONFIRMADO_SURTIENDO');
      const R2 = await evento('ORDER', 'DESPACHADO');
      const R3 = await evento('PEDIDO_B2B', 'CONFIRMADO_SURTIENDO');
      // Regla heredada sobre Despachado de un pedido B2B: ya no se puede crear por la API, se siembra directo.
      const R4 = await s.h.prisma.regla.create({
        data: {
          tenantId: s.base.tenant.id,
          nombre: 'PEDIDO_B2B/DESPACHADO',
          trigger: 'EVENTO_PEDIDO',
          triggerConfig: { origen: 'PEDIDO_B2B', estatus: 'DESPACHADO' },
          filtro: [],
          canal: 'WHATSAPP',
          plantillaNombre: 'pedido_confirmado',
          plantillaIdioma: 'es_MX',
          plantillaCategoria: 'UTILITY',
          plantillaVariables: [],
          activa: true,
        } as any,
      });
      await evento('ORDER', 'LISTO_ENTREGA', { activa: false }); // inactiva
      await evento('ORDER', 'PENDIENTE_CONFIRMACION'); // dispara al crear el pedido
      await evento('PEDIDO_B2B', 'PENDIENTE_CONFIRMACION'); // válida pero nunca dispara
      const otro = await seedBase(s.h.prisma, { slug: 'otro-negocio' });
      await apiRol(s.h, otro, 'DUENO')
        .post('/reglas', reglaBody({ nombre: 'De otro tenant' }))
        .expect(201);

      // Al crear: solo la regla de menudeo «Pendiente de confirmación»; un pedido B2B no dispara ninguna.
      const o = (
        await postCheckoutMixto(
          s.h,
          s.base.tenant.slug,
          bodyCheckout(s.base, {
            items: [{ productId: s.base.productoA.id, cantidad: 2 }],
          }),
        )
      ).body;
      const p = await crearPublicoB2b(s.h, s.base);
      await waitForCalls(s.h.fakes.queueAdd);
      await waitForCalls(s.h.fakes.reglaEnvio, 1);
      await cederEventLoop();
      expect(s.h.fakes.reglaEnvio).toHaveBeenCalledTimes(1);
      expect(s.h.fakes.reglaEnvio.mock.calls[0][2].nombre).toBe('ORDER/PENDIENTE_CONFIRMACION');
      s.h.fakes.reglaEnvio.mockClear();

      const ids = {
        [R1.id]: 'R1',
        [R2.id]: 'R2',
        [R3.id]: 'R3',
        [R4.id]: 'R4',
        [o.clienteId]: 'clienteB2C',
        [p.clienteId]: 'clienteB2B',
      };
      const orden = () => dueno().patch(`/orders/${o.id}/avanzar`).expect(200);
      const pedido = () =>
        dueno().patch(`/pedidos-b2b/${p.id}/avanzar`).expect(200);

      await orden(); // ORDER → CONFIRMADO_SURTIENDO
      await waitForCalls(s.h.fakes.reglaEnvio, 1);
      expect(llamada(0, ids)).toStrictEqual({
        tenantId: '<tenant>',
        cliente: { id: '<clienteB2C>', canal: 'B2C', telefono: '5511112222' },
        regla: { id: '<R1>', nombre: 'ORDER/CONFIRMADO_SURTIENDO' },
        contexto: {
          origen: 'ORDER',
          folio: '1',
          total: '90',
          estatus: 'CONFIRMADO_SURTIENDO',
          createdAt: '<iso>',
          items: [{ nombreProducto: 'Café americano', cantidad: 2 }],
          metodoEntrega: 'RECOGER',
          direccionCalle: null,
          direccionNumero: null,
          direccionColonia: null,
          metodoPago: 'EFECTIVO',
          horaRecogidaTipo: 'LO_ANTES_POSIBLE',
          horaRecogida: null,
          fechaEntrega: null,
        },
      });

      await pedido(); // PEDIDO_B2B → CONFIRMADO_SURTIENDO
      await waitForCalls(s.h.fakes.reglaEnvio, 2);
      expect(llamada(1, ids)).toStrictEqual({
        tenantId: '<tenant>',
        cliente: { id: '<clienteB2B>', canal: 'B2B', telefono: null }, // Fase 2: el teléfono de un B2B vive en ClienteTelefono (principal)
        regla: { id: '<R3>', nombre: 'PEDIDO_B2B/CONFIRMADO_SURTIENDO' },
        contexto: {
          origen: 'PEDIDO_B2B',
          folio: 'P-000001',
          total: '662',
          estatus: 'CONFIRMADO_SURTIENDO',
          createdAt: '<iso>',
          items: [
            { nombreProducto: 'Café americano', cantidad: 12 },
            { nombreProducto: 'Concha', cantidad: 4 },
          ],
        },
      });

      await orden(); // LISTO_ENTREGA: su única regla está inactiva
      await cederEventLoop();
      expect(s.h.fakes.reglaEnvio).toHaveBeenCalledTimes(2);

      await orden(); // DESPACHADO
      await waitForCalls(s.h.fakes.reglaEnvio, 3);
      expect(llamada(2, ids).regla).toStrictEqual({
        id: '<R2>',
        nombre: 'ORDER/DESPACHADO',
      });
      // CAMBIA A PROPÓSITO (estados B2B por entrega): B2B ya no se "despacha" — el segundo avanzar es 409 y NO dispara la regla
      // PEDIDO_B2B/DESPACHADO (R4 queda configurada pero sin disparar). Cerrar las entregas completa el pedido sin eventos.
      expect((await dueno().patch(`/pedidos-b2b/${p.id}/avanzar`)).status).toBe(
        409,
      );
      await cerrarEntregasB2b(dueno(), p.id);

      await cederEventLoop();
      expect(s.h.fakes.reglaEnvio).toHaveBeenCalledTimes(3); // ninguna de PENDIENTE, DESPACHADO de B2B, inactiva ni de otro tenant
    });

    it('marcarPagado: en AL_FINAL no dispara; en AL_INICIO confirma y dispara la regla CONFIRMADO_SURTIENDO del origen PEDIDO_B2B', async () => {
      const R3 = await evento('PEDIDO_B2B', 'CONFIRMADO_SURTIENDO');
      const alFinal = await crearPublicoB2b(s.h, s.base);
      await dueno()
        .patch(`/pedidos-b2b/${alFinal.id}/marcar-pagado`)
        .expect(200);
      await cederEventLoop();
      expect(s.h.fakes.reglaEnvio).not.toHaveBeenCalled();

      await configurarB2b(s.h.prisma, s.base.tenant.id, {
        modoCobro: 'AL_INICIO',
      });
      const alInicio = await crearAdminB2b(s.h, s.base, {
        contactoTelefono: '5500000001',
      });
      await dueno()
        .patch(`/pedidos-b2b/${alInicio.id}/marcar-pagado`)
        .expect(200);
      await waitForCalls(s.h.fakes.reglaEnvio, 1);
      expect(llamada(0, { [R3.id]: 'R3' }).regla).toStrictEqual({
        id: '<R3>',
        nombre: 'PEDIDO_B2B/CONFIRMADO_SURTIENDO',
      });
    });

    it('varias reglas del mismo origen y estatus se disparan todas; un PATCH a activa=false o a otro estatus cambia lo que dispara', async () => {
      const A = await evento('ORDER', 'CONFIRMADO_SURTIENDO');
      const B = await evento('ORDER', 'CONFIRMADO_SURTIENDO');
      const o = (
        await postCheckoutMixto(s.h, s.base.tenant.slug, bodyCheckout(s.base))
      ).body;
      await waitForCalls(s.h.fakes.queueAdd);

      await dueno().patch(`/orders/${o.id}/avanzar`).expect(200);
      await waitForCalls(s.h.fakes.reglaEnvio, 2);
      expect(
        s.h.fakes.reglaEnvio.mock.calls.map((c) => c[2].id).sort(),
      ).toStrictEqual([A.id, B.id].sort());

      s.h.fakes.reglaEnvio.mockClear();
      await dueno()
        .patch(`/reglas/${A.id}`)
        .send({ activa: false })
        .expect(200);
      await dueno()
        .patch(`/reglas/${B.id}`)
        .send({ triggerConfig: { origen: 'ORDER', estatus: 'LISTO_ENTREGA' } })
        .expect(200);
      await dueno().patch(`/orders/${o.id}/avanzar`).expect(200); // LISTO_ENTREGA
      await waitForCalls(s.h.fakes.reglaEnvio, 1);
      expect(s.h.fakes.reglaEnvio.mock.calls.map((c) => c[2].id)).toStrictEqual(
        [B.id],
      );
    });

    it('un fallo de la frontera (Botpress) no rompe el avance del pedido', async () => {
      await evento('ORDER', 'CONFIRMADO_SURTIENDO');
      const o = (
        await postCheckoutMixto(s.h, s.base.tenant.slug, bodyCheckout(s.base))
      ).body;
      await waitForCalls(s.h.fakes.queueAdd);
      s.h.fakes.reglaEnvio.mockRejectedValueOnce(new Error('botpress caído'));
      const res = await dueno().patch(`/orders/${o.id}/avanzar`);
      expect(res.status).toBe(200);
      expect(res.body.estadoPedido).toBe('CONFIRMADO_SURTIENDO');
      await waitForCalls(s.h.fakes.reglaEnvio, 1);
    });
  });

  describe('filtro sobre Cliente (POST /reglas/:id/disparar, regla MANUAL)', () => {
    const manual = (
      filtro: unknown[] = [],
      extra: Record<string, unknown> = {},
    ) =>
      crear({
        nombre: 'Manual',
        trigger: 'MANUAL',
        triggerConfig: undefined,
        filtro,
        ...extra,
      });
    const nombresEnviados = () =>
      s.h.fakes.reglaEnvio.mock.calls
        .map((c) => `${c[1].canal}:${c[1].nombre}`)
        .sort();

    /** B2C Ana (2 pedidos), B2C Bob (1, hace 3 días), B2B Luis (1), Lealtad-only Lia (0 pedidos), y un cliente de OTRO tenant. */
    beforeEach(async () => {
      await postCheckoutMixto(
        s.h,
        s.base.tenant.slug,
        bodyCheckout(s.base, {
          clienteNombre: 'Ana',
          clienteTelefono: '5511110001',
        }),
      );
      await postCheckoutMixto(
        s.h,
        s.base.tenant.slug,
        bodyCheckout(s.base, {
          clienteNombre: 'Ana',
          clienteTelefono: '5511110001',
        }),
      );
      jest.setSystemTime(new Date('2026-09-27T16:00:00.000Z'));
      await postCheckoutMixto(
        s.h,
        s.base.tenant.slug,
        bodyCheckout(s.base, {
          clienteNombre: 'Bob',
          clienteTelefono: '5511110002',
        }),
      );
      jest.setSystemTime(new Date('2026-09-30T16:00:00.000Z'));
      await crearPublicoB2b(s.h, s.base, {
        contactoNombre: 'Luis',
        contactoTelefono: '5511110003',
      });
      await apiRol(s.h, s.base, 'DUENO')
        .post('/lealtad/clientes', { nombre: 'Lia', telefono: '5511110004' })
        .expect(201);
      const otro = await seedBase(s.h.prisma, { slug: 'otro-negocio' });
      await postCheckoutMixto(
        s.h,
        otro.tenant.slug,
        bodyCheckout(otro, {
          clienteNombre: 'Ajeno',
          clienteTelefono: '5599990000',
        }),
      );
      await waitForCalls(s.h.fakes.queueAdd, 4);
      s.h.fakes.reset();
      jest.setSystemTime(new Date('2026-09-30T20:00:00.000Z'));
    });

    // Fase 2: un filtro solo alcanza a los clientes del canal del negocio (mayoreo = B2B, menudeo = B2C) y nunca a los de baja.
    // Los datos de arriba mezclan canales en un mismo negocio; cada prueba fija de qué tipo es el negocio.
    const comoNegocio = (tipo: 'RETAIL_B2B' | 'RETAIL_B2C') =>
      s.h.prisma.tenant.update({
        where: { id: s.base.tenant.id },
        data: { tipoStorefront: tipo },
      });

    it('sin filtro ([]): en un negocio de menudeo alcanza a TODOS sus clientes B2C (también al de Lealtad), no a los B2B ni a los de otro tenant', async () => {
      await comoNegocio('RETAIL_B2C');
      const r = await manual([]);
      const res = await dueno().post(`/reglas/${r.id}/disparar`);
      expect(res.status).toBe(201);
      expect(res.body).toStrictEqual({
        clientesMatcheados: 3,
        enviosDisparados: 3,
        bloqueadosPorCandado: 0,
        conError: 0,
      });
      expect(nombresEnviados()).toStrictEqual([
        'B2C:Ana',
        'B2C:Bob',
        'B2C:Lia',
      ]);
      // sin contexto de pedido: enviar(tenant, cliente, regla)
      expect(s.h.fakes.reglaEnvio.mock.calls.every((c) => c.length === 3)).toBe(
        true,
      );
    });

    it('en un negocio de mayoreo, sin filtro solo alcanza a sus clientes B2B', async () => {
      const r = await manual([]);
      const res = await dueno().post(`/reglas/${r.id}/disparar`);
      expect(res.body).toStrictEqual({
        clientesMatcheados: 1,
        enviosDisparados: 1,
        bloqueadosPorCandado: 0,
        conError: 0,
      });
      expect(nombresEnviados()).toStrictEqual(['B2B:Cafetería La Esquina']);
    });

    it('el filtro considera solo el canal del negocio: TOTAL_PEDIDOS >= 1 alcanza B2C en menudeo y B2B en mayoreo', async () => {
      const r = await manual([
        { campo: 'TOTAL_PEDIDOS', operador: 'MAYOR_IGUAL', valor: 1 },
      ]);
      const mayoreo = await dueno().post(`/reglas/${r.id}/disparar`);
      expect(mayoreo.body).toStrictEqual({
        clientesMatcheados: 1,
        enviosDisparados: 1,
        bloqueadosPorCandado: 0,
        conError: 0,
      });
      expect(nombresEnviados()).toStrictEqual(['B2B:Cafetería La Esquina']);
      s.h.fakes.reglaEnvio.mockClear();
      await comoNegocio('RETAIL_B2C');
      const menudeo = await dueno().post(`/reglas/${r.id}/disparar`);
      expect(menudeo.body).toStrictEqual({
        clientesMatcheados: 2,
        enviosDisparados: 2,
        bloqueadosPorCandado: 0,
        conError: 0,
      });
      expect(nombresEnviados()).toStrictEqual(['B2C:Ana', 'B2C:Bob']);
    });

    it('otras condiciones: TOTAL_PEDIDOS >= 2, = 0, y antigüedad del último pedido (>= 2 días / <= 1 día); condiciones combinadas con Y', async () => {
      await comoNegocio('RETAIL_B2C');
      const disparar = async (filtro: unknown[]) => {
        s.h.fakes.reglaEnvio.mockClear();
        const r = await manual(filtro);
        const res = await dueno().post(`/reglas/${r.id}/disparar`).expect(201);
        return {
          resumen: res.body.clientesMatcheados,
          quienes: nombresEnviados(),
        };
      };
      expect(
        await disparar([
          { campo: 'TOTAL_PEDIDOS', operador: 'MAYOR_IGUAL', valor: 2 },
        ]),
      ).toStrictEqual({ resumen: 1, quienes: ['B2C:Ana'] });
      expect(
        await disparar([
          { campo: 'TOTAL_PEDIDOS', operador: 'IGUAL', valor: 0 },
        ]),
      ).toStrictEqual({ resumen: 1, quienes: ['B2C:Lia'] });
      expect(
        await disparar([
          {
            campo: 'ULTIMO_PEDIDO_ANTIGUEDAD_DIAS',
            operador: 'MAYOR_IGUAL',
            valor: 2,
          },
        ]),
      ).toStrictEqual({ resumen: 1, quienes: ['B2C:Bob'] });
      expect(
        await disparar([
          {
            campo: 'ULTIMO_PEDIDO_ANTIGUEDAD_DIAS',
            operador: 'MENOR_IGUAL',
            valor: 1,
          },
        ]),
      ).toStrictEqual({
        resumen: 2,
        quienes: ['B2C:Ana', 'B2C:Lia'],
      });
      expect(
        await disparar([
          { campo: 'TOTAL_PEDIDOS', operador: 'MAYOR_IGUAL', valor: 1 },
          {
            campo: 'ULTIMO_PEDIDO_ANTIGUEDAD_DIAS',
            operador: 'MENOR_IGUAL',
            valor: 1,
          },
        ]),
      ).toStrictEqual({ resumen: 1, quienes: ['B2C:Ana'] });
    });

    it('un fallo de envío se cuenta en conError y no detiene a los demás', async () => {
      await comoNegocio('RETAIL_B2C');
      s.h.fakes.reglaEnvio.mockRejectedValueOnce(new Error('botpress caído'));
      const r = await manual([]);
      const res = await dueno().post(`/reglas/${r.id}/disparar`);
      expect(res.body).toStrictEqual({
        clientesMatcheados: 3,
        enviosDisparados: 2,
        bloqueadosPorCandado: 0,
        conError: 1,
      });
    });

    it('rechazos: no MANUAL (400), inactiva (400), inexistente o de otro tenant (404), Operador (403)', async () => {
      const evt = await evento('ORDER', 'DESPACHADO');
      expectError(
        await dueno().post(`/reglas/${evt.id}/disparar`),
        400,
        'Solo se puede disparar a demanda una Regla de tipo MANUAL.',
      );
      const inactiva = await manual([], { activa: false });
      expectError(
        await dueno().post(`/reglas/${inactiva.id}/disparar`),
        400,
        'Esta Regla está inactiva.',
      );
      expectError(
        await dueno().post(
          '/reglas/00000000-0000-4000-8000-000000000000/disparar',
        ),
        404,
        'Regla no encontrada',
      );
      const otro = await seedBase(s.h.prisma, { slug: 'otro-tenant-2' });
      expectError(
        await apiRol(s.h, otro, 'DUENO').post(
          `/reglas/${inactiva.id}/disparar`,
        ),
        404,
        'Regla no encontrada',
      );
      const r = await manual([]);
      expectError(
        await apiRol(s.h, s.base, 'OPERADOR').post(`/reglas/${r.id}/disparar`),
        403,
        'No tienes permiso para realizar esta acción',
      );
      expect(s.h.fakes.reglaEnvio).not.toHaveBeenCalled();
    });

    it('validación del filtro al crear: IGUAL no aplica a los campos de antigüedad; campo u operador inválidos', async () => {
      expectError(
        await dueno().post(
          '/reglas',
          reglaBody({
            trigger: 'MANUAL',
            triggerConfig: undefined,
            filtro: [
              {
                campo: 'ULTIMO_PEDIDO_ANTIGUEDAD_DIAS',
                operador: 'IGUAL',
                valor: 3,
              },
            ],
          }),
        ),
        400,
        'El operador IGUAL no aplica al campo ULTIMO_PEDIDO_ANTIGUEDAD_DIAS — usa MAYOR_IGUAL o MENOR_IGUAL.',
      );
      expectError(
        await dueno().post(
          '/reglas',
          reglaBody({
            trigger: 'MANUAL',
            triggerConfig: undefined,
            filtro: [{ campo: 'CANAL', operador: 'IGUAL', valor: 1 }],
          }),
        ),
        400,
        'campo must be one of the following values: TOTAL_PEDIDOS, ULTIMO_PEDIDO_ANTIGUEDAD_DIAS, PRIMER_PEDIDO_ANTIGUEDAD_DIAS',
      );
    });
  });

  it('las reglas de otro tenant no aparecen en /reglas', async () => {
    await crear({ nombre: 'Mía' });
    const otro = await seedBase(s.h.prisma, { slug: 'otro-negocio' });
    await apiRol(s.h, otro, 'DUENO')
      .post('/reglas', reglaBody({ nombre: 'Ajena' }))
      .expect(201);
    const lista = await dueno().get('/reglas').expect(200);
    expect(lista.body.map((r: any) => r.nombre)).toStrictEqual(['Mía']);
  });
});
