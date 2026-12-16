# Gimnasio (tipo `GIMNASIO`)

Cuarto tipo de negocio. Primer cliente previsto: Somara. **Construidas la etapa 0 (Cimientos) y la etapa 1 (Catálogo).** Lo marcado como etapa 2 en adelante **todavía no existe** en el código.

## Estado: etapas 0 y 1

- **Tipo:** `TipoStorefront.GIMNASIO` (migración `20261216120000_gimnasio_enum`, solo agrega el valor, con `IF NOT EXISTS` porque alguna base de desarrollo ya lo tenía agregado a mano).
- **Permisos:** «conocido» (`TIPOS_SOPORTADOS`) no da acceso a nada. Cada función lista qué admite (`TIPOS_COMERCIO` = menudeo, mayoreo, hotel; o su propia lista), en `backend/src/common/tipo-negocio.ts`.
- **Panel (API):** `TipoNegocioRutaGuard` (global, entre JWT y roles) responde 403 `TIPO_NEGOCIO_NO_SOPORTADO` en toda ruta con sesión que no esté marcada con `@AdmiteTipos(GIMNASIO)`. Abiertas: `GET /auth/me`, `PATCH /auth/change-password`, `/users` y `/gimnasio/*`. **Cada ruta nueva de gimnasio se abre con `@RutaDeGimnasio()`** (`backend/src/gimnasio/solo-gimnasio.guard.ts`: además la cierra a los otros tipos) y sus `@Roles`.
- **Público:** tienda, lealtad y portal responden 404 / «no disponible»; el bot (`/internal/bot-config`) 403.
- **Procesos:** el barrido de reglas lo omite sin reportar; el webhook de Stripe y la revisión de cobros no procesan cobros suyos (hoy no pueden existir; si apareciera uno, se reporta).
- **Alta:** solo `POST /platform/tenants` y **solo fuera del proyecto de producción** (`RAILWAY_PROJECT_NAME`; en `aelika-production` responde 400). El alta autoservicio siempre crea menudeo. Nace con `estadoTienda = BORRADOR`, `estadoCuenta = ACTIVA`, sin marca.

## Panel del gimnasio (etapa 1)

El gimnasio usa **el mismo armazón, componentes y estilo del resto del panel** ([panel-admin-estilo.md](panel-admin-estilo.md)); **no usa el estilo visual nuevo del diseño de pantallas**, que sirve solo de referencia de estructura y contenido. Las etapas siguientes se construyen con estos mismos componentes (`app/dashboard/_components/`). En `app/dashboard/gimnasio/` solo viven sus pantallas y lo que no es visual (`ui.tsx`: carga de datos, permisos y bloques de formulario con las clases del panel). El menú es `NAV_GIMNASIO` (`nav-items.ts`) en la barra lateral de siempre: **Hoy, Clases y Ajustes** (el Operador solo «Hoy»); en teléfono es el cajón de ☰, sin barra inferior.

**Ajustes** (`/dashboard/gimnasio/ajustes`) se organiza como el de los comercios: un índice de tarjetas por submódulo (`app/dashboard/_components/GruposAjustes.tsx`, compartido) y cada submódulo en su ruta, con «← Volver a Ajustes». Los submódulos y sus roles están en `app/dashboard/gimnasio/ajustes/secciones.ts`; uno nuevo se agrega ahí (y en `RUTAS_PANEL_GIMNASIO`). `/dashboard/gimnasio/paquetes` y `/usuarios` redirigen a su lugar en Ajustes. Disciplinas queda junto a Clases. Las rutas de la API no cambiaron. El rol `DUENO` se muestra como «Dueño».

| Pantalla (web) | API | Operador | Gerente | Dueño |
|---|---|---|---|---|
| Hoy (`/dashboard`), solo lectura | `GET /gimnasio/hoy` | sí | sí | sí |
| Clases | `GET/POST /gimnasio/clases`, `PATCH /:id`, `POST /:id/cancelar` | no | sí | sí |
| Ajustes (índice) | — | no | sí | sí |
| Ajustes › Negocio (`ajustes/negocio`) | `GET/PATCH /gimnasio/ajustes` | no | no | sí |
| Ajustes › Paquetes (`ajustes/paquetes`) | `GET/POST /gimnasio/paquetes`, `PATCH /:id`, `PUT /orden` | no | sí | sí |
| Ajustes › Usuarios (`ajustes/usuarios`) | `GET/POST/PATCH /users` | no | no | sí |
| Disciplinas (desde Clases y Ajustes › Negocio) | `GET/POST /gimnasio/disciplinas`, `PATCH/DELETE /:id` | no | sí | sí |

- **Paquetes:** no se borran, se ocultan. Precio mínimo $10, al menos un método de pago, vigencia fija de 30 días, un solo «Más elegido». La **clase suelta es un paquete normal**. La **clase de prueba** es una sola por gimnasio, siempre 1 clase, solo tarjeta y una por persona, con precio obligatorio; un paquete no puede volverse ni dejar de ser la prueba.
- **Disciplinas:** no se quita una con clases por venir. Quitarla la marca (`eliminadaAt`): las clases pasadas conservan su nombre.
- **Clases:** sueltas o repetidas (una serie = una hora). Instructor, disciplina, cupo y duración obligatorios. Dos clases pueden coincidir a la misma hora. Las que ya empezaron no se editan ni se cancelan, y una cancelada no se reactiva. Cancelar solo marca. El cupo no baja de los lugares ocupados. En «Nueva clase», el día marcado al repetir es el de la fecha de inicio y la sigue hasta que se toca un día a mano; después, cambiar la fecha no los mueve. La clase o la serie se crea solo con «Guardar clase».
- **Series:** al crear una clase repetida se elige la duración (1 semana, 2 semanas, 1 mes o 2 meses; por defecto 1 semana), contada en fechas de calendario desde la fecha de inicio: 7 o 14 días, o hasta un día antes del mismo día del mes siguiente o del subsiguiente (si ese día no existe, hasta fin de mes). Al guardar se crean **todas** sus clases; ningún proceso crea clases después. Si no queda ninguna (los días elegidos ya pasaron), se rechaza. Llave única (serie, fecha original). Editar y cancelar van en fila por negocio (advisory lock).
- **Clases cargadas:** la pantalla Clases muestra hasta qué fecha hay clases por venir sin cancelar (`cargadasHasta`), o avisa que no hay ninguna.
- **«Esta y las siguientes»:** parte la serie. Las anteriores no cambian; de las siguientes, las canceladas y las editadas «solo esta» conservan sus datos. No cambia días ni fecha final (se cancela la serie y se crea otra).
- **Ajustes › Negocio:** nombre, color de marca y horas de anticipación para cancelar (1, 2, 4, 6, 12, 24 o 48; 12 por defecto; `Tenant.horasCancelacionGimnasio`). Las horas solo se guardan.
- **Usuarios:** el Dueño crea Operador o Gerente con contraseña temporal (no se envía correo) y los desactiva. Un solo Dueño: la API rechaza crear o ascender a otro.

### Antes de crear el primer gimnasio real

1. El código con el valor nuevo debe estar desplegado: una versión anterior no sabe leer `GIMNASIO` y fallarían los procesos que recorren todos los negocios. Para revertir el despliegue, primero hay que quitar o cambiar de tipo a los gimnasios.
2. Quitar el candado de producción en `AuthService.crearNegocioDirecto`.
3. Somara no existe en staging ni producción (según el dueño, 2026-12-15) y se creará directamente como gimnasio; no se convierte un negocio de menudeo existente.

## Reglas del producto

### Paquetes y cobro

- Todo lo que se vende es un paquete: nombre, número de clases o ilimitado, vigencia, precio (mínimo $10), métodos de pago (tarjeta, efectivo o ambos), límite de compras por persona, visible u oculto y «Más elegido».
- Vigencia: 30 días fijos en esta fase (el campo existe, no es editable). Vence al final del día 30, hora de Ciudad de México.
- La clase suelta es un paquete normal de 1 clase (el gimnasio elige sus métodos de pago). La clase de prueba es un paquete de 1 clase con precio obligatorio, solo con tarjeta, una por persona y una sola por gimnasio.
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
- Cancelar con la anticipación mínima (12 h por defecto; opciones 1, 2, 4, 6, 12, 24 o 48) devuelve la clase. Cancelar tarde o «No asistió» la pierde. Sin lista de espera ni «Cambiar horario».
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

## Diseño técnico (etapas 2 en adelante, por construir)

### Modelo

Todas las tablas nuevas llevan `tenantId` y se registran en `TenantPrismaService`.

| Pieza | Contenido |
|---|---|
| `Cliente` (existente, canal `B2C`) + `SocioGimnasio` 1:1 | Socio y `telefonoVerificadoAt` |
| `Order` con un `TipoOrden` nuevo + `CompraPaquete` 1:1 | Condiciones copiadas al comprar, origen de cobro (en línea / recepción), estado, activación, vencimiento, clases totales y usadas, anulación y motivo, quién confirmó |
| `Paquete` (existe) | Definición de lo que se vende |
| `Disciplina`, `SerieClase`, `Clase` (existen) | Inicio, cupo, lugares ocupados, instructor, cancelación |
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

## Etapas

| Etapa | Contenido | Estado |
|---|---|---|
| 0. Cimientos | Tipo, permisos, menú propio; arrancar el número de WhatsApp y las plantillas (trámite externo, por confirmar) | Código construido; despliegue por confirmar |
| 1. Catálogo | Paquetes, disciplinas, clases y series | Código construido; despliegue por confirmar |
| 2. Recepción | Socios, compras, confirmación, caducidad, cola y anulaciones | Por construir |
| 3. Reservas | Cupo, cancelaciones, extensiones y lista (con pruebas de concurrencia) | Por construir |
| 4. Acceso del socio | Código, tienda, reservar y cancelar | Por construir |
| 5. Tarjeta | Compra, reembolsos, revisión de cobros, Pagos y reportes | Por construir |
| 6. Avisos | Las 8 plantillas y recordatorios | Por construir |

Cada etapa usa migraciones aditivas; un valor de enum nuevo va en su propia migración.

## Pruebas

`backend/src/common/tipo-gimnasio.spec.ts`, `backend/test/characterization/gimnasio.char-spec.ts` (recorre **todas** las rutas con sesión y exige 403 salvo las abiertas a propósito), `backend/test/characterization/gimnasio-catalogo.char-spec.ts` (permisos por rol, reglas de paquetes, series y aislamiento), `frontend/app/dashboard/gimnasio.test.tsx` y `frontend/app/dashboard/gimnasio/gimnasio-pantallas.test.tsx`.
