import { Body, Controller, ForbiddenException, UseGuards, Get, HttpCode, Patch, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { RegistroService, CODIGO_CORREO_NO_VERIFICADO } from './registro.service';
import { ipCliente, LIMITES, LimitesService } from './limites.service';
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
  ) {}

  /** Alta por pasos: cuenta verificada que aún no tiene negocio (token propio, no es una sesión de panel). */
  @Public()
  @UseGuards(AltaGuard)
  @Get('alta')
  estadoAlta(@Req() req: PeticionAlta) {
    return this.alta.estado(req.cuentaAltaId);
  }

  @Public()
  @UseGuards(AltaGuard)
  @Post('alta/negocio')
  crearNegocio(@Req() req: PeticionAlta, @Body() dto: AltaNegocioDto) {
    return this.alta.crearNegocio(req.cuentaAltaId, dto);
  }

  @Public()
  @Get('slug-availability')
  async slugAvailability(@Query('slug') slug: string, @Req() req: Request) {
    await this.limites.consumir(LIMITES.slugIp, ipCliente(req), { abierto: true });
    const motivo = await this.authService.revisarSlug((slug ?? '').toLowerCase());
    return { slug, available: motivo === null, motivo };
  }

  // No crea nada todavía ni entrega sesión: manda el código (ver RegistroService).
  @Public()
  @Post('register')
  async register(@Body() dto: RegisterDto, @Req() req: Request) {
    await this.limites.consumir(LIMITES.registroIp, ipCliente(req));
    return this.registro.registrar(dto);
  }

  @Public()
  @Post('verificar-correo')
  @HttpCode(200)
  async verificarCorreo(@Body() dto: VerificarCorreoDto, @Req() req: Request) {
    await this.limites.consumir(LIMITES.verificarIp, ipCliente(req));
    return this.registro.verificar(dto.registroId, dto.codigo);
  }

  @Public()
  @Post('reenviar-codigo')
  @HttpCode(200)
  async reenviarCodigo(@Body() dto: ReenviarCodigoDto, @Req() req: Request) {
    await this.limites.consumir(LIMITES.reenvioIp, ipCliente(req));
    return this.registro.reenviar(dto.registroId);
  }

  @Public()
  @Post('login')
  async login(@Body() dto: LoginDto, @Req() req: Request) {
    const ip = ipCliente(req);
    const email = normalizarCorreo(dto.email);
    await this.limites.consumir(LIMITES.loginIp, ip, { abierto: true });
    await this.limites.consumir(LIMITES.loginCorreoIp, `${email}|${ip}`, { abierto: true });
    await this.limites.consumir(LIMITES.loginCorreo, email, { abierto: true });
    try {
      return await this.authService.login(dto);
    } catch (err) {
      if (!(err instanceof UnauthorizedException)) throw err;
      // Cuenta verificada sin negocio: entra a continuar su alta, no al panel.
      const sinNegocio = await this.alta.entrar(email, dto.password);
      if (sinNegocio) return sinNegocio;
      const registroId = await this.registro.pendienteDeLogin(email, dto.password);
      if (!registroId) throw err;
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
