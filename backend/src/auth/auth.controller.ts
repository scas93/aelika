import { Body, Controller, ForbiddenException, UseGuards, Get, HttpCode, Patch, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RegistroService, CODIGO_CORREO_NO_VERIFICADO } from './registro.service';
import { LIMITES, LimitesService } from './limites.service';
import { emitirDispositivo, leerDispositivo } from './dispositivo';
import { registroAbierto, RegistroAbiertoGuard } from './registro-abierto';
import { normalizarCorreo } from './correo-usuario';
import { ReenviarCodigoDto, VerificarCorreoDto } from './dto/verificacion.dto';
import { AuthService } from './auth.service';
import { AltaGuard, type PeticionAlta } from './alta.guard';
import { AltaService } from './alta.service';
import { AltaNegocioDto } from './dto/alta-negocio.dto';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { Public } from './decorators/public.decorator';
import { CurrentUser } from './decorators/current-user.decorator';
import { TenantPrismaService } from '../prisma/tenant-prisma.service';
import { PrismaService } from '../prisma/prisma.service';
import { leerConfigPlataforma, presentarCuenta, SELECT_CUENTA } from '../plataforma/cuenta';
import type { JwtPayload } from '../common/types/jwt-payload.type';
import { TipoStorefront } from '../../generated/prisma/enums';
import { AdmiteTipos } from '../common/tipo-negocio.guard';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tenantPrisma: TenantPrismaService,
    private readonly prisma: PrismaService,
    private readonly registro: RegistroService,
    private readonly limites: LimitesService,
    private readonly alta: AltaService,
    private readonly config: ConfigService,
  ) {}

  /** Alta por pasos: cuenta verificada que aún no tiene negocio (token propio, no es una sesión de panel). */
  @Public()
  @UseGuards(RegistroAbiertoGuard, AltaGuard)
  @Get('alta')
  estadoAlta(@Req() req: PeticionAlta) {
    return this.alta.estado(req.cuentaAltaId);
  }

  @Public()
  @UseGuards(RegistroAbiertoGuard, AltaGuard)
  @Post('alta/negocio')
  crearNegocio(@Req() req: PeticionAlta, @Body() dto: AltaNegocioDto) {
    return this.alta.crearNegocio(req.cuentaAltaId, dto);
  }

  @Public()
  @UseGuards(RegistroAbiertoGuard)
  @Get('slug-availability')
  async slugAvailability(@Query('slug') slug: string) {
    const motivo = await this.authService.revisarSlug((slug ?? '').toLowerCase());
    return { slug, available: motivo === null, motivo };
  }

  // No crea nada todavía ni entrega sesión: manda el código (ver RegistroService, que limita los envíos por correo).
  @Public()
  @UseGuards(RegistroAbiertoGuard)
  @Post('register')
  async register(@Body() dto: RegisterDto) {
    return this.registro.registrar(dto);
  }

  // Los intentos se limitan por código (5) y los códigos por correo.
  @Public()
  @UseGuards(RegistroAbiertoGuard)
  @Post('verificar-correo')
  @HttpCode(200)
  async verificarCorreo(@Body() dto: VerificarCorreoDto) {
    return this.registro.verificar(dto.registroId, dto.codigo);
  }

  @Public()
  @UseGuards(RegistroAbiertoGuard)
  @Post('reenviar-codigo')
  @HttpCode(200)
  async reenviarCodigo(@Body() dto: ReenviarCodigoDto) {
    return this.registro.reenviar(dto.registroId);
  }

  /**
   * Los límites cuentan solo los fallos, por cuenta (o por cuenta + dispositivo que ya había entrado), y responden igual exista
   * o no el correo.
   */
  @Public()
  @Post('login')
  async login(@Body() dto: LoginDto) {
    const email = normalizarCorreo(dto.email);
    const secreto = this.config.getOrThrow<string>('JWT_SECRET');
    const dispositivo = leerDispositivo(secreto, email, dto.dispositivo);
    const opciones = {
      abierto: true,
      mensaje: 'Demasiados intentos fallidos con este correo.',
    };
    const contados = dispositivo
      ? [await this.limites.consumir(LIMITES.loginDispositivo, `${email}|${dispositivo}`, opciones)]
      : [
          await this.limites.consumir(LIMITES.loginCorreo, email, opciones),
          await this.limites.consumir(LIMITES.loginCorreoHora, email, opciones),
        ];
    // La contraseña era buena: el intento no cuenta y este dispositivo queda reconocido.
    const entro = async <T extends object>(sesion: T) => {
      await this.limites.devolver(...contados);
      return { ...sesion, dispositivo: emitirDispositivo(secreto, email, dispositivo ?? undefined) };
    };
    try {
      return await entro(await this.authService.login(dto));
    } catch (err) {
      if (!(err instanceof UnauthorizedException)) {
        await this.limites.devolver(...contados);
        throw err;
      }
      // Con el registro cerrado, un alta a medias no entra: se responde como cualquier credencial mala.
      if (!registroAbierto()) throw err;
      // Cuenta verificada sin negocio: entra a continuar su alta, no al panel.
      const sinNegocio = await this.alta.entrar(email, dto.password);
      if (sinNegocio) return entro(sinNegocio);
      const registroId = await this.registro.pendienteDeLogin(email, dto.password);
      if (!registroId) throw err;
      await this.limites.devolver(...contados);
      throw new ForbiddenException({
        statusCode: 403,
        message: 'Falta verificar tu correo.',
        code: CODIGO_CORREO_NO_VERIFICADO,
        registroId,
      });
    }
  }

  // El panel de gimnasio solo necesita su sesión y cambiar la contraseña.
  @AdmiteTipos(TipoStorefront.GIMNASIO)
  @Get('me')
  async me(@CurrentUser() user: JwtPayload) {
    // tenant.nombre/tipoStorefront/slug van aquí (relation include, no una
    // query aparte) para que el dashboard los tenga sin una segunda
    // llamada. slug se agregó para el link/QR de auto-registro de Lealtad
    // (registrar-cliente-tab.tsx) — es el único lugar abierto a los 3 roles
    // que expone el tenant en sesión; GET /tenant/me también lo tiene pero
    // es @Roles(DUENO), no sirve para Operador/Gerente.
    const record = await this.tenantPrisma.client.user.findUnique({
      where: { id: user.sub },
      select: {
        id: true,
        nombre: true,
        email: true,
        rol: true,
        tenantId: true,
        // ubicacion: dato público del storefront; permite imprimir el negocio en comandas sin GET /tenant/me (solo Dueño).
        tenant: { select: { nombre: true, tipoStorefront: true, slug: true, modulosDesactivados: true, ubicacion: true, estadoTienda: true, publicadaAt: true, ...SELECT_CUENTA } },
      },
    });
    if (!record) return record;
    // Plan, estado de cuenta y prueba (solo lectura) salen agrupados en tenant.cuenta; no se repiten sueltos.
    const { plan, estadoCuenta, pruebaTerminaAt, ...tenant } = record.tenant;
    const config = await leerConfigPlataforma(this.prisma);
    return { ...record, tenant: { ...tenant, cuenta: presentarCuenta({ plan, estadoCuenta, pruebaTerminaAt }, config) } };
  }

  @AdmiteTipos(TipoStorefront.GIMNASIO)
  @Patch('change-password')
  async changePassword(
    @CurrentUser() user: JwtPayload,
    @Body() dto: ChangePasswordDto,
  ) {
    await this.authService.changePassword(
      user.sub,
      dto.currentPassword,
      dto.newPassword,
    );
    return { success: true };
  }
}
