# Gimnasio (tipo `GIMNASIO`)

Cuarto tipo de negocio. Primer cliente previsto: Somara. **Diseño cerrado; construida solo la etapa 0 (Cimientos).** Lo marcado como etapa 1 en adelante **todavía no existe** en el código.

## Estado: etapa 0

- **Tipo:** `TipoStorefront.GIMNASIO` (migración `20261216120000_gimnasio_enum`, solo agrega el valor, con `IF NOT EXISTS` porque alguna base de desarrollo ya lo tenía agregado a mano).
- **Permisos:** «conocido» (`TIPOS_SOPORTADOS`) no da acceso a nada. Cada función lista qué admite (`TIPOS_COMERCIO` = menudeo, mayoreo, hotel; o su propia lista), en `backend/src/common/tipo-negocio.ts`.
- **Panel (API):** `TipoNegocioRutaGuard` (global, entre JWT y roles) responde 403 `TIPO_NEGOCIO_NO_SOPORTADO` en toda ruta con sesión que no esté marcada con `@AdmiteTipos(GIMNASIO)`. Hoy solo `GET /auth/me` y `PATCH /auth/change-password`. **Cada ruta nueva de gimnasio se abre con ese decorador y sus `@Roles`.**
- **Panel (web):** menú propio con solo «Inicio» para los tres roles; las demás rutas muestran «Esta sección no está habilitada» sin montarse (`RUTAS_PANEL_GIMNASIO` en `frontend/lib/tipos-negocio.ts`). En pantalla el rol `DUENO` se llama «Admin», como en los demás tipos.
- **Público:** tienda, lealtad y portal responden 404 / «no disponible»; el bot (`/internal/bot-config`) 403.
- **Procesos:** el barrido de reglas lo omite sin reportar; el webhook de Stripe y la revisión de cobros no procesan cobros suyos (hoy no pueden existir; si apareciera uno, se reporta).
- **Alta:** solo `POST /platform/tenants` y **solo fuera del proyecto de producción** (`RAILWAY_PROJECT_NAME`; en `aelika-production` responde 400). El alta autoservicio siempre crea menudeo. Nace con `estadoTienda = BORRADOR`, `estadoCuenta = ACTIVA`, sin marca.
- **Usuarios Gerente y Operador:** en la etapa 0 no hay pantalla ni endpoint para crearlos en un gimnasio (Usuarios está cerrado).

### Antes de crear el primer gimnasio real

1. El código con el valor nuevo debe estar desplegado: una versión anterior no sabe leer `GIMNASIO` y fallarían los procesos que recorren todos los negocios. Para revertir el despliegue, primero hay que quitar o cambiar de tipo a los gimnasios.
2. Quitar el candado de producción en `AuthService.crearNegocioDirecto`.
3. Somara no existe en staging ni producción (según el dueño, 2026-12-15) y se creará directamente como gimnasio; no se convierte un negocio de menudeo existente.

## Reglas del producto

### Paquetes y cobro

- Todo lo que se vende es un paquete: nombre, número de clases o ilimitado, vigencia, precio (mínimo $10), métodos de pago (tarjeta, efectivo o ambos), límite de compras por persona, visible u oculto y «Más elegido».
- Vigencia: 30 días fijos en esta fase (el campo existe, no es editable). Vence al final del día 30, hora de Ciudad de México.
- La clase suelta es un paquete de 1 clase. La clase de prueba es un paquete con precio obligatorio. Las dos se venden solo con tarjeta en la tienda.
- El socio paga exactamente el precio que ve. **La comisión de Stripe la maneja el dueño fuera del sistema** (precios y liquidación): no se construye ningún mecanismo y el cobro actual no cambia.
- Sin SPEI, cobro recurrente, congelar, renovación automática ni reglamento.
- Pago en recepción: el operador solo confirma «pago recibido» (no se captura el método). El paquete se activa al confirmar.
- Pagos separa por origen: «En línea» y «En recepción».
- El pago pendiente en recepción caduca al final del tercer día.

### Saldo, cola y límites

- Un paquete activo y como máximo uno en cola. El de la cola empieza cuando el activo vence o se agota, lo que pase primero. Si se anula el activo, empieza en ese momento.
- Las clases sobrantes se pierden al vencer.
- Estados del socio (se calculan, no se guardan): Activo, Por vencer (7 días o menos), Vencido, Sin clases, Prueba.
- Prueba: solo quien nunca ha tenido un paquete confirmado, una por teléfono, y no puede quedar en cola.
- Límite por persona: de por vida en ese gimnasio; cuentan solo las compras confirmadas. Una compra reembolsada cuenta para el límite y para la prueba; una confirmación deshecha, no.

### Clases, reservaciones y asistencia

- Disciplina (editable por gimnasio), horario, cupo e instructor (texto libre). Los días cerrados no aplican.
- Series repetidas; al editar o cancelar: «solo esta» o «esta y las siguientes».
- Reservar gasta una clase. Se reserva hasta 7 días calendario antes y hasta que la clase empieza, solo dentro de la vigencia del paquete activo (si la clase es posterior al vencimiento se rechaza con un mensaje claro).
- Ilimitado: sin límite diario. Nadie puede tener dos reservas a la misma hora de inicio ni la misma clase dos veces (aplica a todos los paquetes).
- Cancelar con la anticipación mínima (12 h por defecto; configurable de 1 a 48) devuelve la clase. Cancelar tarde o «No asistió» la pierde. Sin lista de espera ni «Cambiar horario».
- Tomar un lugar es atómico. Si la clase se llenó: «Esta clase se acaba de llenar», sin descontar.
- Si el gimnasio cancela una clase, devuelve la clase y avisa. Si el paquete vence antes de 7 días después de esa clase, se extiende hasta ese séptimo día (solo ese paquete).
- Pase de lista: Asistió / No asistió. La lista se cierra sola a las 3 am del día siguiente y los no marcados quedan «No asistió». Se puede reabrir; si no se vuelve a cerrar, la cierra el siguiente barrido de las 3 am.

### Correcciones y reembolsos (solo Gerente y Dueño, siempre con motivo)

- **Deshacer** una confirmación: solo si no hay uso ni reservas.
- **Anular por reembolso:** admite uso y cancela las reservas futuras sin penalizar; las clases tomadas no se revierten.
- Reembolso con tarjeta: desde Pagos (no desde el panel de Stripe, que no anula el paquete). En efectivo: se devuelve fuera de Aelika y se marca anulado.

### Roles

| Rol | Puede |
|---|---|
| Operador | Hoy, tomar lista, agregar persona (alta de socio con nombre y teléfono), reservar por un socio, ver socios, registrar compra y confirmar pago. Sin Pagos, Paquetes ni Reportes |
| Gerente | Lo anterior más clases, paquetes, pagos y reportes. Sin Usuarios ni Ajustes |
| Dueño | Lo anterior más Ajustes y Usuarios. «Mi plan» queda fuera de esta fase |

Sin paquete se puede crear el socio, pero no reservar.

Reportes: ventas por periodo y origen (por fecha de confirmación, sin anuladas), asistencia por clase y disciplina, ocupación, socios por vencer y vencidos.

### Acceso del socio y avisos

- Tienda: `pide.aelika.com/{slug}` (Somara: `somara`). Registro con nombre, teléfono, correo opcional y código por WhatsApp; sin contraseñas. Solo teléfonos de México a 10 dígitos; se **rechaza** cualquier otro formato (no se recorta a los últimos 10). Sin menores de edad en esta fase.
- WhatsApp sale de un número propio del gimnasio con plantillas propias, no del bot compartido.
- Recordatorios: clase la noche anterior (alrededor de las 8 pm), vencimiento 3 días antes y saldo agotado (cuando, tras reservar, queda en cero). Con paquete en cola no se avisa vencimiento ni saldo agotado.
- **8 plantillas:** código, confirmación de reservación, recordatorio de clase, recordatorio de vencimiento, confirmación de compra, clase cancelada, cambio de horario y saldo agotado.

## Decisiones sobre los casos difíciles

| Caso | Decisión |
|---|---|
| A. El paquete se agota, empieza el de la cola y luego se cancela una reserva | El anterior conserva la clase devuelta hasta su vencimiento y se gasta primero |
| B. Un pago exitoso rompe una regla (cola llena, prueba ya no válida) | Validar al crear y al confirmar, un solo pago pendiente por socio y, si aun así choca, reembolso automático que queda registrado y avisa a Gerente y Dueño |
| C. Deshacer frente a anular | Dos acciones separadas (ver «Correcciones y reembolsos») |
| D. Cambio de horario con reservas (puede chocar con otra o caer tras el vencimiento) | Se conserva la reserva, se avisa y se puede cancelar sin costo hasta que la clase empiece |

## Diseño técnico (etapas 1 en adelante, por construir)

### Modelo

Todas las tablas nuevas llevan `tenantId` y se registran en `TenantPrismaService`.

| Pieza | Contenido |
|---|---|
| `Cliente` (existente, canal `B2C`) + `SocioGimnasio` 1:1 | Socio y `telefonoVerificadoAt` |
| `Order` con un `TipoOrden` nuevo + `CompraPaquete` 1:1 | Condiciones copiadas al comprar, origen de cobro (en línea / recepción), estado, activación, vencimiento, clases totales y usadas, anulación y motivo, quién confirmó |
| `Paquete` | Definición de lo que se vende |
| `Disciplina`, `SerieClase`, `Clase` | Inicio, cupo, lugares ocupados, instructor, cancelación |
| `Reservacion` | Estado, asistencia, marca de «cancelación libre», quién la creó |
| `MovimientoClases` | Historial de cada descuento y devolución |
| `EnvioGimnasio` | Una fila única por aviso, para no duplicar |

### Qué se reutiliza y con qué cuidado

- **Stripe** (PaymentIntent, huella de checkout, webhook, `Payment`, reembolso). El webhook necesita rama por tipo (hoy encola «pedido recibido» y «pago confirmado» con texto de pedido). La activación del paquete va **en la misma transacción** que marca el pago. Un `succeeded` reenviado tras un reembolso no debe reactivar.
- `Order.estadoPago` nace `PAGADO` por defecto: una compra en recepción debe nacer `PENDIENTE`.
- `Payment` exige PaymentIntent: «En recepción» se lee de `Order` y su detalle.
- La revisión de cobros busca pedidos `B2C`: debe reconocer las compras de paquete antes de cobrar con tarjeta.
- Códigos por WhatsApp (`CodigosStore`, `EnviarCodigoAccesoService`, `SesionPortal`, límites): el registro del gimnasio manda códigos a números no autorizados de antemano; revisar límites contra abuso.
- El motor de reglas no se usa para los recordatorios (servicio y bitácora propios).
- El proxy de la tienda hoy solo distingue mayoreo; hay que agregarle el gimnasio.

### Operaciones delicadas

- **Orden de bloqueo único:** socio → clase → paquete. El bloqueo del socio protege la cola y la regla de la misma hora. El lugar se toma solo si `ocupados < cupo`, junto con el descuento de la clase. Bajar el cupo por debajo de los inscritos se rechaza.
- **Cancelar una clase completa:** se marca cancelada primero y luego se devuelve socio por socio, reanudable.
- **Cola:** las fechas del paquete en cola no se fijan al comprar; se activa dentro de la reserva que agota el saldo, o con fecha igual al vencimiento del anterior.
- **Recordatorios:** insertar la fila única antes de enviar; ventana de 20:00 a 23:00.
- **Series:** clases generadas unas semanas por adelantado, únicas por serie y fecha.

## Etapas

| Etapa | Contenido | Estado |
|---|---|---|
| 0. Cimientos | Tipo, permisos, menú propio; arrancar el número de WhatsApp y las plantillas (trámite externo, por confirmar) | Código construido; despliegue por confirmar |
| 1. Catálogo | Paquetes, disciplinas, clases y series | Por construir |
| 2. Recepción | Socios, compras, confirmación, caducidad, cola y anulaciones | Por construir |
| 3. Reservas | Cupo, cancelaciones, extensiones y lista (con pruebas de concurrencia) | Por construir |
| 4. Acceso del socio | Código, tienda, reservar y cancelar | Por construir |
| 5. Tarjeta | Compra, reembolsos, revisión de cobros, Pagos y reportes | Por construir |
| 6. Avisos | Las 8 plantillas y recordatorios | Por construir |

Cada etapa usa migraciones aditivas; un valor de enum nuevo va en su propia migración.

## Pruebas

`backend/src/common/tipo-gimnasio.spec.ts`, `backend/test/characterization/gimnasio.char-spec.ts` (recorre **todas** las rutas con sesión de la aplicación y exige 403 salvo las abiertas a propósito) y `frontend/app/dashboard/gimnasio.test.tsx`. Al abrir una ruta nueva al gimnasio hay que sumarla a la lista `abiertas` de la prueba de caracterización.
