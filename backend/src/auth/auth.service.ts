import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { MODALIDADES_POR_DEFECTO } from '../common/modalidades-cobro';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { ColorMarca, Role, TipoStorefront } from '../../generated/prisma/enums';
import { CrearNegocioDto } from './dto/register.dto';
import { buscarUsuarioPorCorreo, normalizarCorreo } from './correo-usuario';
import { slugPermitido, SLUGS_RESERVADOS } from './slugs';
import type { Prisma } from '../../generated/prisma/client';
import { LoginDto } from './dto/login.dto';
import { JwtPayload } from '../common/types/jwt-payload.type';
import { horarioSemanaVacio, normalizarHorarioSemana } from '../common/horario';
import { generateApiKey } from '../common/api-key';
import { estadoInicialTienda } from '../common/tienda-estado';
import { estadoCuentaInicial } from '../plataforma/cuenta';
import { pasoAltaPendiente } from '../common/alta-pasos';
import {
  TIPOS_SOPORTADOS,
  errorTipoNoSoportado,
  exigirTipo,
} from '../common/tipo-negocio';
import { PROYECTO_PRODUCCION } from '../portal/portal-config';

export const SALT_ROUNDS = 10;
export type DatosNegocio = Omit<CrearNegocioDto, 'password'>;
// Para que un correo inexistente tarde lo mismo que una contraseña equivocada.
const HASH_SENUELO = bcrypt.hashSync('sin-usuario', SALT_ROUNDS);

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  /** Para la disponibilidad en vivo: null si se puede usar; si no, por qué. */
  async revisarSlug(slug: string): Promise<'INVALIDO' | 'RESERVADO' | 'EN_USO' | null> {
    if (SLUGS_RESERVADOS.has(slug)) return 'RESERVADO';
    if (!slugPermitido(slug)) return 'INVALIDO';
    return (await this.prisma.tenant.findUnique({ where: { slug } })) ? 'EN_USO' : null;
  }

  /** El slug es público (es la dirección de la tienda): sí se puede decir que está ocupado. */
  async assertSlugDisponible(slug: string): Promise<void> {
    if (!slugPermitido(slug)) {
      throw new BadRequestException('Esa dirección no está disponible. Elige otra.');
    }
    if (await this.prisma.tenant.findUnique({ where: { slug } })) {
      throw new ConflictException('Ese slug ya está en uso');
    }
  }

  /** Alta por el operador de la plataforma (cualquier tipo): sin verificación de correo. */
  async crearNegocioDirecto({ password, ...datos }: CrearNegocioDto) {
    // Un tipo sin soporte no se crea: ningún estado inicial ni configuración de menudeo se le aplica por default.
    exigirTipo(
      datos.tipoStorefront,
      TIPOS_SOPORTADOS,
      'crear negocio desde la plataforma',
      { negocio: datos.slug, estado: 400 },
    );
    // Gimnasio en construcción (etapa 0): solo se crea en local y staging.
    if (
      datos.tipoStorefront === TipoStorefront.GIMNASIO &&
      process.env.RAILWAY_PROJECT_NAME === PROYECTO_PRODUCCION
    ) {
      throw errorTipoNoSoportado(400);
    }
    await this.assertSlugDisponible(datos.slug);
    const email = normalizarCorreo(datos.email);
    if (await buscarUsuarioPorCorreo(this.prisma, email)) {
      throw new ConflictException('Ese correo ya está registrado');
    }
    const { user } = await this.crearCuenta({ ...datos, email }, await bcrypt.hash(password, SALT_ROUNDS));
    return { id: user.tenantId, slug: datos.slug, adminEmail: email };
  }

  /** Crea el negocio y su Admin. Quien llama ya validó slug y correo. */
  async crearCuenta(
    dto: DatosNegocio,
    passwordHash: string,
    {
      db = this.prisma,
      userId,
      pasoAlta,
    }: { db?: PrismaService | Prisma.TransactionClient; userId?: string; pasoAlta?: number } = {},
  ) {
    exigirTipo(
      dto.tipoStorefront,
      TIPOS_SOPORTADOS,
      'crear cuenta de negocio',
      {
        negocio: dto.slug,
        estado: 400,
      },
    );
    // Plan por defecto del catálogo (placeholder editable por el operador). Sin plan por defecto el alta no falla: queda sin plan.
    const planPorDefecto = await db.planAelika.findFirst({ where: { porDefecto: true, activo: true }, select: { id: true } });

    const horarioAtencion = dto.horarioAtencion
      ? normalizarHorarioSemana(dto.horarioAtencion)
      : horarioSemanaVacio();

    const tenant = await db.tenant.create({
      data: {
        slug: dto.slug,
        nombre: dto.nombreNegocio,
        tipoStorefront: dto.tipoStorefront,
        giroNegocio: dto.giroNegocio,
        // Solo menudeo B2C nace en borrador (la tienda no es pública hasta que el Admin publica); B2B y hotel, publicados.
        estadoTienda: estadoInicialTienda(dto.tipoStorefront),
        // Menudeo B2C nace «en prueba» SIN fecha (la prueba arranca al publicar); B2B y hotel, activos y sin prueba.
        estadoCuenta: estadoCuentaInicial(dto.tipoStorefront),
        planId: planPorDefecto?.id,
        // Un menudeo nuevo nace con la marca configurada (Tinta): sin logo muestra sus iniciales.
        colorMarca: dto.tipoStorefront === TipoStorefront.RETAIL_B2C ? ColorMarca.TINTA : undefined,
        pasoAlta,
        horarioAtencion: horarioAtencion as any,
        ubicacion: dto.ubicacion,
        botApiKey: generateApiKey(),
        // Un negocio de mayoreo nuevo arranca solo con «A crédito» activa (también es el default de la columna).
        modalidadesCobroB2b: [...MODALIDADES_POR_DEFECTO],
        users: {
          create: {
            id: userId,
            nombre: dto.nombreDueno,
            email: dto.email,
            passwordHash,
            rol: Role.DUENO,
          },
        },
      },
      include: { users: true },
    });

    const user = tenant.users[0];
    return this.buildSession(user.id, tenant.id, user.email, user.rol, pasoAlta);
  }

  async login(dto: LoginDto) {
    const user = await buscarUsuarioPorCorreo(this.prisma, dto.email);
    if (!user) {
      await bcrypt.compare(dto.password, HASH_SENUELO);
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const passwordMatches = await bcrypt.compare(
      dto.password,
      user.passwordHash,
    );
    if (!passwordMatches) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    if (!user.activo) {
      throw new UnauthorizedException('Este usuario está desactivado');
    }

    return this.buildSession(user.id, user.tenantId, user.email, user.rol, await this.pasoPendiente(user));
  }

  /** Paso del alta que el Admin dejó a medias (para que el login lo regrese ahí); undefined si no hay. */
  async pasoPendiente(user: { tenantId: string; rol: Role }) {
    if (user.rol !== Role.DUENO) return undefined;
    const tenant = await this.prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { pasoAlta: true, estadoTienda: true } });
    return pasoAltaPendiente(tenant?.pasoAlta, tenant?.estadoTienda);
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });

    const passwordMatches = await bcrypt.compare(
      currentPassword,
      user.passwordHash,
    );
    if (!passwordMatches) {
      throw new UnauthorizedException('La contraseña actual no es correcta');
    }

    const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    });
  }

  buildSession(
    userId: string,
    tenantId: string,
    email: string,
    rol: Role,
    pasoAlta?: number,
  ) {
    const payload: JwtPayload = { sub: userId, tenantId, email, rol };
    return {
      accessToken: this.jwtService.sign(payload),
      user: { id: userId, tenantId, email, rol },
      // Solo aparece con un alta a medias: las sesiones de siempre no cambian.
      ...(pasoAlta ? { pasoAlta } : {}),
    };
  }
}
