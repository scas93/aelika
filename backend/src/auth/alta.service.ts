import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { TipoStorefront } from '../../generated/prisma/enums';
import { AuthService } from './auth.service';
import { buscarUsuarioPorCorreo } from './correo-usuario';
import { slugPermitido } from './slugs';
import { ALTA_PASO_MARCA } from '../common/alta-pasos';
import type { AltaNegocioDto } from './dto/alta-negocio.dto';

/** Secreto distinto al del panel: un token de alta nunca sirve como sesión de panel. */
export const secretoAlta = (config: ConfigService) =>
  `${config.getOrThrow<string>('JWT_SECRET')}:alta`;

/** Paso donde continúa una cuenta verificada sin negocio. */
export const PASO_NEGOCIO = 3;

const slugOcupado = () =>
  new ConflictException({
    statusCode: 409,
    message: 'Ya está en uso. Prueba con otro nombre.',
    code: 'SLUG_OCUPADO',
  });

/**
 * Cuenta verificada sin negocio (`CuentaSinNegocio`): no es usuario ni tenant, así que no entra al panel, no toca el
 * multi-tenancy, no sale en ningún listado y no aparta slug. El negocio se crea en el paso 3.
 */
@Injectable()
export class AltaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async correoOcupado(email: string): Promise<boolean> {
    return !!(
      (await buscarUsuarioPorCorreo(this.prisma, email)) ??
      (await this.prisma.cuentaSinNegocio.findUnique({ where: { email } }))
    );
  }

  sesion(cuentaId: string) {
    return {
      accessToken: this.jwt.sign(
        { sub: cuentaId, tipo: 'ALTA' },
        { secret: secretoAlta(this.config), expiresIn: '7d' },
      ),
      alta: { paso: PASO_NEGOCIO },
    };
  }

  /** Login de una cuenta sin negocio (`email` ya normalizado). null si no es una o la contraseña no coincide. */
  async entrar(email: string, password: string) {
    const cuenta = await this.prisma.cuentaSinNegocio.findUnique({
      where: { email },
    });
    return cuenta && (await bcrypt.compare(password, cuenta.passwordHash))
      ? this.sesion(cuenta.id)
      : null;
  }

  async estado(cuentaId: string) {
    const cuenta = await this.prisma.cuentaSinNegocio.findUnique({
      where: { id: cuentaId },
    });
    if (!cuenta)
      throw new UnauthorizedException('Tu alta ya terminó. Inicia sesión.');
    return {
      paso: PASO_NEGOCIO,
      nombreDueno: cuenta.nombre,
      email: cuenta.email,
    };
  }

  /**
   * Crea el negocio y su Admin (mismo id que la cuenta) y devuelve la sesión de panel. Repetir la petición después de un
   * éxito (se perdió la respuesta) devuelve la sesión del negocio ya creado.
   */
  async crearNegocio(cuentaId: string, dto: AltaNegocioDto) {
    if (!slugPermitido(dto.slug)) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Ese nombre está reservado. Prueba con otro.',
        code: 'SLUG_RESERVADO',
      });
    }
    const cuenta = await this.prisma.cuentaSinNegocio.findUnique({
      where: { id: cuentaId },
    });
    if (!cuenta) return this.yaCreado(cuentaId);
    if (await buscarUsuarioPorCorreo(this.prisma, cuenta.email)) {
      throw new ConflictException(
        'Ese correo ya entra a un negocio. Inicia sesión.',
      );
    }
    if (await this.prisma.tenant.findUnique({ where: { slug: dto.slug } }))
      throw slugOcupado();

    try {
      const sesion = await this.prisma.$transaction(async (tx) => {
        // Quien borra la cuenta crea el negocio: un doble envío no crea dos.
        const { count } = await tx.cuentaSinNegocio.deleteMany({
          where: { id: cuentaId },
        });
        if (count !== 1) return null;
        return this.auth.crearCuenta(
          {
            ...dto,
            tipoStorefront: TipoStorefront.RETAIL_B2C,
            nombreDueno: cuenta.nombre,
            email: cuenta.email,
          },
          cuenta.passwordHash,
          { db: tx, userId: cuenta.id, pasoAlta: ALTA_PASO_MARCA },
        );
      });
      return sesion ?? (await this.yaCreado(cuentaId));
    } catch (err) {
      // Carrera: otra persona creó esa liga entre la revisión y el alta. La transacción se revierte y la cuenta sigue.
      if ((err as { code?: string }).code === 'P2002') throw slugOcupado();
      throw err;
    }
  }

  private async yaCreado(cuentaId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: cuentaId } });
    if (!user?.activo)
      throw new UnauthorizedException('Tu alta ya terminó. Inicia sesión.');
    return this.auth.buildSession(user.id, user.tenantId, user.email, user.rol, await this.auth.pasoPendiente(user));
  }
}
