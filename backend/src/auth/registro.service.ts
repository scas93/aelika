import {
  BadRequestException,
  GoneException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { createHmac, randomInt, randomUUID } from 'crypto';
import { CODIGOS_STORE, type CodigosStore } from '../portal/codigos-store';
import { PrismaService } from '../prisma/prisma.service';
import { CorreoCuentaService } from '../correos/correo-cuenta.service';
import { SALT_ROUNDS } from './auth.service';
import { AltaService } from './alta.service';
import { normalizarCorreo } from './correo-usuario';
import { esCorreoDesechable } from './correo-desechable';
import {
  ESPERA_ENTRE_ENVIOS_SEG,
  hashClave,
  LimitesService,
  servicioNoDisponible,
} from './limites.service';
import { RegisterDto } from './dto/register.dto';

export const CODIGO_TTL_SEG = 10 * 60;
export const CODIGO_MAX_INTENTOS = 5;
/** Cuánto vive un registro sin verificar antes de desaparecer solo. */
export const REGISTRO_TTL_SEG = 24 * 60 * 60;
export const CODIGO_CORREO_NO_VERIFICADO = 'CORREO_NO_VERIFICADO';

/**
 * Registro pendiente (solo en Redis): la cuenta NO existe en la base hasta verificar el correo (el negocio, hasta el paso 3 del alta). Con un
 * correo que ya tiene cuenta se guarda igual (`existente`), con un código que nunca se envía, para que todas las
 * respuestas sean iguales y no se pueda saber si un correo está registrado.
 */
interface Pendiente {
  datos: { nombreDueno: string; email: string };
  passwordHash: string;
  existente: boolean;
}

const claveRegistro = (id: string) => `cuenta:reg:${id}`;
const claveCodigo = (id: string) => `cuenta:cod:${id}`;
const claveCorreo = (email: string) => `cuenta:correo:${hashClave(email)}`;

const errorCodigo = (code: string, message: string) =>
  new BadRequestException({ statusCode: 400, message, code });

const registroVencido = () =>
  new GoneException({
    statusCode: 410,
    message: 'Tu registro venció. Vuelve a llenar el formulario.',
    code: 'REGISTRO_VENCIDO',
  });

@Injectable()
export class RegistroService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly alta: AltaService,
    private readonly correos: CorreoCuentaService,
    private readonly limites: LimitesService,
    @Inject(CODIGOS_STORE) private readonly store: CodigosStore,
    private readonly config: ConfigService,
  ) {}

  async registrar(dto: RegisterDto) {
    const email = normalizarCorreo(dto.email);
    if (esCorreoDesechable(email)) {
      throw new BadRequestException({
        statusCode: 400,
        message:
          'No aceptamos correos temporales o desechables. Usa un correo que consultes siempre.',
        code: 'CORREO_DESECHABLE',
      });
    }
    await this.limites.consumirEnvio(email);

    const existente = await this.alta.correoOcupado(email);
    const passwordHash = await bcrypt.hash(dto.password, SALT_ROUNDS);
    const pendiente: Pendiente = {
      datos: { nombreDueno: dto.nombreDueno, email },
      passwordHash,
      existente,
    };
    const registroId = randomUUID();
    await this.enStore(async () => {
      await this.store.escribir(
        claveRegistro(registroId),
        JSON.stringify(pendiente),
        REGISTRO_TTL_SEG,
      );
      await this.store.escribir(
        claveCorreo(email),
        registroId,
        REGISTRO_TTL_SEG,
      );
    });
    await this.emitirCodigo(registroId, pendiente);
    return { registroId, email, reenviarEnSegundos: ESPERA_ENTRE_ENVIOS_SEG };
  }

  /** Código nuevo para un registro pendiente: invalida el anterior. */
  async reenviar(registroId: string) {
    const pendiente = await this.leer(registroId);
    if (!pendiente) throw registroVencido();
    await this.limites.consumirEnvio(pendiente.datos.email);
    await this.emitirCodigo(registroId, pendiente);
    return { reenviarEnSegundos: ESPERA_ENTRE_ENVIOS_SEG };
  }

  /** Con el código correcto se crea la cuenta (todavía sin negocio) y se entrega la sesión del alta. */
  async verificar(registroId: string, codigo: string) {
    const pendiente = await this.leer(registroId);
    if (!pendiente) throw registroVencido();

    const resultado = await this.enStore(() =>
      this.store.verificarCodigo(
        claveCodigo(registroId),
        this.hashCodigo(registroId, codigo),
        CODIGO_MAX_INTENTOS,
      ),
    );
    if (resultado === 'NO_EXISTE')
      throw errorCodigo(
        'CODIGO_VENCIDO',
        'El código venció o ya se usó. Pide uno nuevo.',
      );
    if (resultado === 'AGOTADO')
      throw errorCodigo(
        'CODIGO_AGOTADO',
        'Agotaste los intentos de este código. Pide uno nuevo.',
      );
    const incorrecto = () =>
      errorCodigo('CODIGO_INCORRECTO', 'El código no es correcto.');
    if (resultado !== 'OK' || pendiente.existente) throw incorrecto();

    // Otro registro del mismo correo pudo verificarse antes: no se crea nada ni se toca la cuenta existente.
    if (await this.alta.correoOcupado(pendiente.datos.email))
      throw incorrecto();

    let sesion: ReturnType<AltaService['sesion']>;
    try {
      const cuenta = await this.prisma.cuentaSinNegocio.create({
        data: {
          email: pendiente.datos.email,
          nombre: pendiente.datos.nombreDueno,
          passwordHash: pendiente.passwordHash,
        },
      });
      sesion = this.alta.sesion(cuenta.id);
    } catch (err) {
      if ((err as { code?: string }).code !== 'P2002') throw err;
      throw incorrecto();
    }
    await this.enStore(async () => {
      await this.store.borrar(claveRegistro(registroId));
      await this.store.borrar(claveCorreo(pendiente.datos.email));
    }).catch(() => undefined); // La cuenta ya existe: lo pendiente vence solo.
    return sesion;
  }

  /**
   * Para el login: el registroId si hay un registro sin verificar con ese correo y ESA contraseña (así quien cerró la
   * ventana puede retomarlo). null en cualquier otro caso, o si Redis no responde.
   */
  async pendienteDeLogin(
    email: string,
    password: string,
  ): Promise<string | null> {
    try {
      const registroId = await this.store.leer(
        claveCorreo(normalizarCorreo(email)),
      );
      const pendiente = registroId ? await this.leer(registroId) : null;
      return pendiente &&
        (await bcrypt.compare(password, pendiente.passwordHash))
        ? registroId
        : null;
    } catch {
      return null;
    }
  }

  private async leer(registroId: string): Promise<Pendiente | null> {
    const json = await this.enStore(() =>
      this.store.leer(claveRegistro(registroId)),
    );
    return json ? (JSON.parse(json) as Pendiente) : null;
  }

  private async emitirCodigo(registroId: string, pendiente: Pendiente) {
    const codigo = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.enStore(() =>
      this.store.guardarCodigo(
        claveCodigo(registroId),
        this.hashCodigo(registroId, codigo),
        CODIGO_TTL_SEG,
      ),
    );
    // Sin esperar el envío: la respuesta tarda lo mismo exista o no la cuenta.
    void this.correos.enviar(
      pendiente.datos.email,
      pendiente.existente
        ? {
            asunto: 'Ya tienes una cuenta en Aelika',
            titulo: 'Ya tienes una cuenta',
            parrafos: [
              'Alguien intentó registrar un negocio con este correo, pero ya tiene una cuenta. No cambiamos nada.',
              'Si fuiste tú, entra desde «Inicia sesión» con tu contraseña de siempre. Si usas otro negocio, regístralo con otro correo.',
            ],
            nota: 'Si no lo pediste, puedes ignorar este correo.',
          }
        : {
            asunto: 'Tu código de verificación de Aelika',
            titulo: 'Verifica tu correo',
            parrafos: [
              'Escribe este código para terminar de crear tu cuenta:',
              'El código expira en 10 minutos.',
            ],
            destacado: codigo,
            nota: 'Si no lo pediste, ignora este correo.',
          },
    );
  }

  private hashCodigo(registroId: string, codigo: string) {
    return createHmac('sha256', this.config.getOrThrow<string>('JWT_SECRET'))
      .update(`${registroId}:${codigo}`)
      .digest('hex');
  }

  private async enStore<T>(op: () => Promise<T>): Promise<T> {
    try {
      return await op();
    } catch {
      throw servicioNoDisponible();
    }
  }
}
