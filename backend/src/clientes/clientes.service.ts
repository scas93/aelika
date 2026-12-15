import { Injectable } from '@nestjs/common';
import {
  Cliente,
  ClienteCanal,
  EstadoPago,
  Prisma,
  TipoOrden,
} from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TenantPrismaService } from '../prisma/tenant-prisma.service';
import { normalizarTelefono } from '../common/telefono';
import { canalDeNegocio, OMITIR_CAMPOS_B2B } from './cliente-b2b';
import { ListClientesQueryDto } from './dto/list-clientes-query.dto';
import { SummaryQueryDto } from './dto/summary-query.dto';

interface SincronizarClienteInput {
  tenantId: string;
  canal: ClienteCanal;
  telefono: string;
  nombre: string;
  correo?: string | null;
  fechaPedido: Date;
}

/**
 * Resuelve (crea o actualiza nombre/correo de) la entidad Cliente cada vez que se crea un pedido
 * (Order o PedidoB2b) — ver los 3 call sites en PublicService.createOrder,
 * PublicPedidosB2bService.createPedido y PedidosB2bService.create. Siempre
 * se llama dentro de la misma transacción que crea el pedido (recibe `tx`,
 * nunca el cliente Prisma raíz) para que ambos se confirmen o reviertan
 * juntos — no es una notificación best-effort, es parte de los datos del
 * pedido.
 *
 * Desde Módulo 2, `sincronizarDesdePedido` se llama ANTES de crear el
 * Order/PedidoB2b (no después, como en Módulo 1 Etapa 1) — clienteId es una
 * FK requerida en ambos modelos, así que el Cliente tiene que existir
 * primero. El método devuelve el Cliente resuelto (creado o actualizado)
 * precisamente para eso: el caller usa `cliente.id` como `clienteId` al
 * crear el pedido, en la misma transacción.
 */
@Injectable()
export class ClientesService {
  constructor(
    private readonly tenantPrisma: TenantPrismaService,
    private readonly prisma: PrismaService,
  ) {}

  /** Canal de los clientes del negocio de la sesión (mayoreo = B2B, menudeo = B2C). */
  private async canalDelNegocio(tenantId: string): Promise<ClienteCanal> {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { tipoStorefront: true },
    });
    return canalDeNegocio(tenant.tipoStorefront, tenantId);
  }

  /**
   * Directorio de clientes del tenant en sesión — filtro de tenant ya lo
   * pone TenantPrismaService (cliente está registrado ahí, ver
   * tenant-prisma.service.ts). `q` busca por nombre (contains insensitive) o
   * teléfono: se le quita todo lo que no sea dígito y se compara contra
   * `telefono` (que ya se guarda normalizado, solo dígitos — ver
   * normalizarTelefono), así que "55 1234" o "55-1234" encuentran al mismo
   * cliente que "5512345678". Si `q` no trae ningún dígito, la mitad de
   * teléfono del OR simplemente no se agrega (buscar "" en `contains` haría
   * match con todo).
   */
  async findAll(query: ListClientesQueryDto, tenantId: string) {
    const q = query.q?.trim();
    const digits = q ? q.replace(/\D/g, '') : '';
    const busqueda: Prisma.ClienteWhereInput = q
      ? {
          OR: [
            { nombre: { contains: q, mode: 'insensitive' } },
            ...(digits ? [{ telefono: { contains: digits } }] : []),
          ],
        }
      : {};
    // conPedidos: solo clientes con al menos un pedido contable (Top clientes). Sin el
    // parámetro el directorio muestra también a los de totalPedidos = 0.
    // Top clientes (conPedidos) solo cuenta clientes del canal del negocio, salvo que se pida otro canal explícito.
    const canal =
      query.canal ??
      (query.conPedidos ? await this.canalDelNegocio(tenantId) : undefined);
    const where: Prisma.ClienteWhereInput = {
      AND: [
        busqueda,
        ...(query.conPedidos ? [{ totalPedidos: { gt: 0 } }] : []),
        ...(canal ? [{ canal }] : []),
      ],
    };

    const skip = (query.page - 1) * query.limit;

    const [data, total] = await Promise.all([
      this.tenantPrisma.client.cliente.findMany({
        where,
        // Los campos B2B solo se exponen al pedir canal=B2B; sin canal el contrato es el de siempre.
        omit:
          canal === ClienteCanal.B2B
            ? {
                favoritoB2b: true,
                ultimoAccesoAt: true,
                resumenSemanalActivo: true,
                resumenSemanalCorreo: true,
                resumenSemanalActivadoAt: true,
                entregaConfirmadaActivo: true,
              }
            : OMITIR_CAMPOS_B2B,
        orderBy: { [query.ordenarPor]: query.orden },
        skip,
        take: query.limit,
      }),
      this.tenantPrisma.client.cliente.count({ where }),
    ]);

    return {
      data,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    };
  }

  // Etapa 1 (Módulo 4 / Dashboard) — clientes nuevos vs. recurrentes por
  // día, sobre la misma ventana de 10 días que OrdersService.summaryDaily
  // (mismo patrón: una sola query de la ventana completa, agrupada en
  // memoria por día — ver ese método para el razonamiento de por qué no
  // usa groupBy aquí). "Nuevo" en el día D = su primerPedidoAt cae en D;
  // "recurrente" = tuvo un pedido en D pero primerPedidoAt es de un día
  // anterior. Cuenta clientes distintos por día, no pedidos — dos pedidos
  // del mismo cliente el mismo día cuentan una sola vez, así que esta
  // serie diverge a propósito de la de OrdersService.summaryDaily.
  async summaryDaily(query: SummaryQueryDto) {
    const DIAS = 10;
    const DIA_MS = 24 * 60 * 60 * 1000;
    const desdeHoy = new Date(query.desde);
    const hastaHoy = new Date(query.hasta);

    const dias = Array.from({ length: DIAS }, (_, i) => {
      const offsetMs = (DIAS - 1 - i) * DIA_MS;
      const desde = new Date(desdeHoy.getTime() - offsetMs);
      const hasta = new Date(hastaHoy.getTime() - offsetMs);
      return { fecha: desde.toISOString().slice(0, 10), desde, hasta };
    });

    // Solo pedidos PAGADO: un intento de pago no cuenta como cliente del día.
    const orders = await this.tenantPrisma.client.order.findMany({
      where: {
        tipo: TipoOrden.B2C,
        createdAt: { gte: dias[0].desde, lte: hastaHoy },
        estadoPago: EstadoPago.PAGADO,
      },
      select: { createdAt: true, clienteId: true },
    });

    const clienteIds = [...new Set(orders.map((o) => o.clienteId))];
    const clientes = await this.tenantPrisma.client.cliente.findMany({
      where: { id: { in: clienteIds } },
      select: { id: true, primerPedidoAt: true },
    });
    const primerPedidoPorCliente = new Map(
      clientes.map((c) => [c.id, c.primerPedidoAt]),
    );

    return dias.map(({ fecha, desde, hasta }) => {
      const clientesDelDia = new Set(
        orders
          .filter((o) => o.createdAt >= desde && o.createdAt <= hasta)
          .map((o) => o.clienteId),
      );

      let nuevos = 0;
      let recurrentes = 0;
      for (const clienteId of clientesDelDia) {
        const primerPedidoAt = primerPedidoPorCliente.get(clienteId);
        const esNuevo =
          !!primerPedidoAt &&
          primerPedidoAt >= desde &&
          primerPedidoAt <= hasta;
        if (esNuevo) {
          nuevos++;
        } else {
          recurrentes++;
        }
      }

      return { fecha, nuevos, recurrentes };
    });
  }

  // Etapa 1 (Módulo 4 / Dashboard) — clientes con al menos un pedido en una
  // ventana rodante de 7 días terminando ahora, independiente de la
  // ventana de 10 días de summaryDaily (no es un recorte de esa serie).
  // ultimoPedidoAt ya se actualiza en cada pedido nuevo del cliente (ver
  // sincronizarDesdePedido), así que "activo" se resuelve con un solo
  // count sobre Cliente — no hace falta tocar Order para esto.
  async activos(tenantId: string) {
    const DIAS = 7;
    const desde = new Date(Date.now() - DIAS * 24 * 60 * 60 * 1000);

    const clientesActivos = await this.tenantPrisma.client.cliente.count({
      // totalPedidos > 0: un cliente sin pedidos contables (solo intentos de pago, o
      // dado de alta en Lealtad) tiene ultimoPedidoAt = fecha de alta, no un pedido.
      where: {
        canal: await this.canalDelNegocio(tenantId),
        ultimoPedidoAt: { gte: desde },
        totalPedidos: { gt: 0 },
      },
    });

    return { clientesActivos };
  }

  /**
   * Alta de Cliente para el Módulo de Lealtad (`lealtad/`) — a diferencia de
   * `sincronizarDesdePedido`, aquí NO hay pedido de por medio: se llama
   * desde una sesión JWT normal del dashboard (usa `this.tenantPrisma`, no
   * un `tx` recibido), y solo busca-o-crea, nunca actualiza un Cliente ya
   * existente (si ya tiene pedidos reales, su nombre/correo/fechas no deben
   * pisarse solo porque alguien lo dio de alta en Lealtad).
   *
   * `totalPedidos: 0` y `primerPedidoAt`/`ultimoPedidoAt` = fecha de alta
   * son el mismo estado que tiene cualquier Cliente sin pedidos contables
   * (ver cliente-contadores.ts). Cuando este Cliente hace su primer pedido
   * contable, `recalcularContadoresCliente` lo recalcula desde sus pedidos:
   * totalPedidos 1 y primerPedidoAt/ultimoPedidoAt = fecha de ese pedido.
   */
  async buscarOCrearParaLealtad(
    nombre: string,
    telefonoCrudo: string,
  ): Promise<Cliente> {
    const telefono = normalizarTelefono(telefonoCrudo);

    const existente = await this.tenantPrisma.client.cliente.findFirst({
      where: { canal: ClienteCanal.B2C, telefono },
    });
    if (existente) {
      return existente;
    }

    const ahora = new Date();
    try {
      return await this.tenantPrisma.client.cliente.create({
        data: {
          canal: ClienteCanal.B2C,
          telefono,
          nombre,
          primerPedidoAt: ahora,
          ultimoPedidoAt: ahora,
          totalPedidos: 0,
        } as unknown as Prisma.ClienteUncheckedCreateInput, // tenantId lo inyecta TenantPrismaService
      });
    } catch (error: unknown) {
      // Condición de carrera: dos altas simultáneas con el mismo teléfono
      // (mismo motivo que el resto del proyecto evita MAX+1 sin lock, ver
      // CLAUDE.md) — el unique [tenantId, canal, telefono] rechaza el
      // segundo create con P2002; en ese caso el Cliente ya existe, se
      // regresa el que ganó la carrera en vez de fallar.
      if ((error as { code?: string })?.code === 'P2002') {
        const ganador = await this.tenantPrisma.client.cliente.findFirst({
          where: { canal: ClienteCanal.B2C, telefono },
        });
        if (ganador) {
          return ganador;
        }
      }
      throw error;
    }
  }

  /**
   * Variante explícita-por-tenantId de buscarOCrearParaLealtad — mismo
   * criterio que sincronizarDesdePedido: recibe el cliente Prisma y el
   * tenantId como parámetros en vez de resolverlos de this.tenantPrisma
   * (que depende de una sesión JWT que no existe en el flujo público de
   * auto-registro, ver PublicLealtadService). Misma lógica de
   * busca-o-crea-nunca-actualiza y la misma resolución de condición de
   * carrera (P2002) que la variante autenticada — solo cambia de dónde
   * sale el tenantId y qué cliente Prisma ejecuta las queries.
   */
  async buscarOCrearParaLealtadPublico(
    prisma: Prisma.TransactionClient,
    tenantId: string,
    nombre: string,
    telefonoCrudo: string,
  ): Promise<Cliente> {
    const telefono = normalizarTelefono(telefonoCrudo);

    const existente = await prisma.cliente.findFirst({
      where: { tenantId, canal: ClienteCanal.B2C, telefono },
    });
    if (existente) {
      return existente;
    }

    const ahora = new Date();
    try {
      return await prisma.cliente.create({
        data: {
          tenantId,
          canal: ClienteCanal.B2C,
          telefono,
          nombre,
          primerPedidoAt: ahora,
          ultimoPedidoAt: ahora,
          totalPedidos: 0,
        },
      });
    } catch (error: unknown) {
      if ((error as { code?: string })?.code === 'P2002') {
        const ganador = await prisma.cliente.findFirst({
          where: { tenantId, canal: ClienteCanal.B2C, telefono },
        });
        if (ganador) {
          return ganador;
        }
      }
      throw error;
    }
  }

  async sincronizarDesdePedido(
    tx: Prisma.TransactionClient,
    input: SincronizarClienteInput,
  ): Promise<Cliente> {
    const telefono = normalizarTelefono(input.telefono);

    return tx.cliente.upsert({
      where: {
        tenantId_canal_telefono: {
          tenantId: input.tenantId,
          canal: input.canal,
          telefono,
        },
      },
      create: {
        tenantId: input.tenantId,
        canal: input.canal,
        telefono,
        nombre: input.nombre,
        correo: input.correo ?? null,
        // Contadores en 0 y fechas = fecha de alta: el pedido que se crea justo
        // después NO cuenta todavía (puede ser un intento de pago TARJETA). Si
        // cuenta, el caller llama recalcularContadoresCliente en la misma tx.
        primerPedidoAt: input.fechaPedido,
        ultimoPedidoAt: input.fechaPedido,
        totalPedidos: 0,
      },
      update: {
        nombre: input.nombre,
        // Solo se sobreescribe si este pedido sí trajo correo — uno que no
        // lo capturó (Order.clienteCorreo es opcional) no debe borrar un
        // correo ya conocido de un pedido anterior del mismo cliente.
        ...(input.correo ? { correo: input.correo } : {}),
        // Contadores intactos a propósito (ver cliente-contadores.ts).
      },
    });
  }
}
