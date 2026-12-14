import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsPositive,
  Matches,
  Max,
  Min,
  IsString,
  IsUrl,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { HorarioSemanaDto } from '../../common/dto/horario-semana.dto';
import { VentanaRecepcionB2bDto } from '../../common/dto/ventana-recepcion-b2b.dto';
import {
  FacturacionModo,
  GiroNegocio,
  PedidoB2bModoCobro,
} from '../../../generated/prisma/enums';

// slug/nombre are intentionally absent — out of scope for now (see CLAUDE.md).
export class UpdateTenantDto {
  @IsOptional()
  @IsEnum(GiroNegocio)
  giroNegocio?: GiroNegocio;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  mensajeBienvenida?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(200)
  stripeContactEmail?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => HorarioSemanaDto)
  horarioAtencion?: HorarioSemanaDto;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  ubicacion?: string;

  @IsOptional()
  @IsEnum(FacturacionModo)
  facturacionModo?: FacturacionModo;

  // Menudeo: pago en efectivo en el checkout. Apagarlo exige cobros con tarjeta activos (lo valida TenantService.updateMine).
  @IsOptional()
  @IsBoolean()
  aceptaEfectivo?: boolean;

  @IsOptional()
  @IsBoolean()
  aceptaTarjeta?: boolean;

  // Modalidades de cobro B2B activas (Ajustes → Pagos). Reemplaza al antiguo pedidoB2bModoCobro, que ya no se edita por la
  // API (el ValidationPipe whitelist lo descarta). Al menos una, sin repetidas; solo negocios de mayoreo (lo valida el servicio).
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, {
    message: 'Debe quedar activa al menos una modalidad de cobro',
  })
  @ArrayUnique()
  @IsEnum(PedidoB2bModoCobro, { each: true })
  modalidadesCobroB2b?: PedidoB2bModoCobro[];

  @IsOptional()
  @IsInt()
  @Min(0) // 0 = sin mínimo
  pedidoB2bMinimoPiezas?: number;

  // Todo-o-nada: si se manda, deben venir los 4 campos (validados dentro de
  // VentanaRecepcionB2bDto). @IsOptional() en class-validator ignora tanto
  // undefined (no tocar) como null (borrar la ventana configurada) — ver
  // normalizarVentanaRecepcion en common/ventana-recepcion-b2b.ts.
  @IsOptional()
  @ValidateNested()
  @Type(() => VentanaRecepcionB2bDto)
  ventanaRecepcionB2b?: VentanaRecepcionB2bDto | null;

  // Sentido Aelika -> Botpress (ver comentario en schema.prisma) — a
  // diferencia de botApiKey, estos los captura Santiago desde Botpress y
  // aquí solo se guardan, nunca se generan ni se regeneran del lado de
  // Aelika.
  @IsOptional()
  @IsUrl({ require_tld: false })
  @MaxLength(500)
  botWebhookUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  botWebhookSecret?: string;

  // Umbral del candado de frecuencia (días entre envíos MARKETING al mismo
  // Cliente) — ver ReglaCandadoService y el comentario del campo en
  // schema.prisma.
  @IsOptional()
  @IsInt()
  @IsPositive()
  candadoMarketingDias?: number;

  // Reglas de entrega del menudeo (B2C): horas de anticipación por método y días máximos para agendar (0 = sin regla / solo hoy).
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10080)
  anticipacionPickupMinutos?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10080)
  anticipacionDomicilioMinutos?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  diasMaxAgendarPickup?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  diasMaxAgendarDomicilio?: number;

  // Calendario del portal del cliente B2B (Fase 4, 4c). Hora en Ciudad de México.
  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'portalHoraEntrega debe ser una hora HH:mm válida',
  })
  portalHoraEntrega?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(168)
  portalHorasAgregarDia?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(168)
  portalHorasModificar?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(4)
  portalHorizonteSemanas?: number;

  // Opcional: null o "" lo quita. Se normaliza a 10 dígitos (acepta espacios, guiones y lada +52).
  @IsOptional()
  @IsString()
  @MaxLength(30)
  numeroAtencion?: string | null;
}
