# Mandado

App web instalable para planear el mandado de la quincena y registrar lo que se gasta en Soriana y Carne Mart. Funciona sin señal.

Dirección, una vez publicada: https://dariomr98.github.io/mandado/

Es independiente de Auren: no comparten datos. El repositorio solo tiene código. **Nunca subas tickets reales**: traen tu nombre, la terminación de tu tarjeta y lo que compras.

## Puesta en marcha (una sola vez)

Los datos viven en un proyecto gratuito de [Supabase](https://supabase.com), que también envía los códigos de acceso.

1. **Crea el proyecto** en Supabase.
2. **Crea las tablas:** SQL Editor → pega todo el contenido de [`supabase/schema.sql`](supabase/schema.sql) → Run.
3. **Configura el envío de correos:** Authentication → Emails → SMTP Settings. El remitente incluido en Supabase manda solo 2 correos por hora, únicamente a miembros del proyecto, y puede que no deje editar las plantillas. Con una cuenta de Gmail basta:
   - Host `smtp.gmail.com`, puerto `465`, usuario y remitente: tu correo de Gmail.
   - Contraseña: una [contraseña de aplicación](https://myaccount.google.com/apppasswords) de Google, no la de tu cuenta. Se escribe solo en Supabase.
4. **Haz que el correo traiga un código y no un enlace:** Authentication → Emails → Templates. Cambia el cuerpo de **dos** plantillas, *Confirm sign up* (primera vez) y *Magic link* (las siguientes), por:
   ```html
   <p>Tu código para entrar a Mandado es:</p>
   <h2>{{ .Token }}</h2>
   ```
   Deja activada la opción *Confirm email* del proveedor Email.
5. **Conecta la app:** copia [`.env.example`](.env.example) como `.env.local` y escribe ahí la URL del proyecto y la llave *publishable*. Git ignora ese archivo. El build se detiene si la llave no es *publishable*.
6. **Publica** la app (sección siguiente).
7. **Entra tú primero.** La primera cuenta que entra crea el hogar; desde ese momento nadie más puede entrar sin invitación.

### Publicar

La dirección `/mandado/` corresponde a un repositorio llamado **`mandado`**, con el contenido de esta carpeta en su raíz. No se puede publicar ahí desde `budget-tracker`: GitHub Pages da un solo sitio por repositorio, y el de ese es Auren.

En el repositorio `mandado`:

1. **Settings → Secrets and variables → Actions → New repository secret:** crea `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY`.
2. **Settings → Pages → Source: GitHub Actions.**
3. Sube el código a `main`. [`publicar.yml`](.github/workflows/publicar.yml) ejecuta `npm run build` y publica `dist/`, ahora y con cada cambio. También se puede lanzar a mano desde la pestaña Actions.

Si falta un valor o la llave no es *publishable*, el flujo falla y queda publicada la versión anterior.

### Instalar en el teléfono

- **iPhone:** abre la dirección en Safari → Compartir → **Agregar a inicio**. Abre la app **desde el ícono** y entra ahí: en iPhone, la app instalada no comparte la sesión con Safari.
- **Android:** Chrome → menú ⋮ → **Instalar app**.

Antes de usarla sin señal, revisa que Ajustes → Sin conexión diga «✓ La app ya está guardada en este teléfono». La primera descarga pesa unos 8 MB porque incluye los lectores de PDF y de fotos.

### Agregar la segunda cuenta

Ajustes → Hogar → escribe su correo → **Agregar**. Esa persona instala la app y entra con ese correo. Las dos cuentas ven y editan lo mismo.

### Pausa del plan gratuito

Supabase pausa los proyectos gratuitos con muy poca actividad durante una semana. Si pasa, la app sigue funcionando con lo guardado en el teléfono y muestra «Sin conexión»; al reactivar el proyecto en el panel de Supabase, se sincroniza. No dejes pasar meses: después de cierto plazo ya no se puede reactivar desde el panel.

## Cómo funciona

**Quincenas.** Empiezan el 15 y el último día del mes, los días de pago, para que lo comprado el mismo 15 cuente en la quincena que empieza. Se cambia en Ajustes, por ejemplo a 1 y 16.

**Presupuesto.** Un solo monto para todo el mandado. Se puede cambiar cuando sea y las quincenas siguientes lo heredan hasta que pongas otro.

**Listas.** El precio estimado es el **último precio normal** de tus tickets, sin contar promociones, y se puede cambiar a mano. El total se compara con lo disponible de la quincena de la lista. Al guardar un ticket, sus productos se marcan como comprados en la lista y dejan de sumar, para no contarlos dos veces.

**Importar tickets.** Todo se lee en el teléfono; el archivo no se envía a ningún lado.

| Tienda | Qué se importa | Cómo se lee |
|---|---|---|
| Soriana | El PDF que envía la tienda | Texto del PDF, exacto |
| Carne Mart | Foto del ticket, o un PDF escaneado | Reconocimiento de texto (OCR), puede fallar |

La vista previa avisa si los productos no suman el total del ticket, si una línea no se pudo leer o si *cantidad × precio* no da el total. Con OCR, si solo un dígito del peso no cuadra, se corrige con el precio y el total, y queda señalado. Un ticket ya guardado se detecta y no se duplica.

**Asociación con el catálogo.** Un producto nuevo trae una sugerencia que hay que confirmar, una por una o todas juntas. Los ambiguos siempre se eligen a mano. Lo confirmado se recuerda. Lo que no confirmes se guarda igual y queda «Por asociar» en Precios. En Soriana, el producto se identifica con SKU **y** nombre, porque el ticket solo imprime 3 dígitos y se repiten (002 es una miel y también una papa).

**Precios.** *Típico* es la mediana de los últimos 6 precios normales del producto. **Alza fuerte** es que el último precio normal esté 20 % o más arriba de la mediana de los anteriores. Nunca se mezclan precios por kilo con precios por pieza.

## Sin señal, sincronización y conflictos

- Cada cambio se guarda en el teléfono (IndexedDB) junto con su lugar en la cola, en una sola operación. Cerrar la app no pierde nada.
- La cola se envía al volver la señal, al abrir la app y cada pocos segundos mientras esté abierta. Un cambio sale de la cola solo cuando el servidor lo confirma, y repetir un envío no duplica nada. Con la app cerrada no se sincroniza: iPhone no lo permite.
- **Conflictos: gana la última edición.** Se compara la hora en que se hizo cada cambio, no la hora en que llegó. Se decide por registro completo: si las dos cuentas editan el mismo producto de una lista, queda entero el de quien editó después y el otro cambio se pierde sin aviso. Editar registros distintos, como dos productos de la misma lista, no es conflicto. Borrar cuenta como una edición.
- Depende del reloj de cada teléfono. Si uno está adelantado, el servidor recorta su hora a la del servidor.
- La sesión queda guardada en el teléfono. Si se revoca, los datos siguen disponibles y el indicador pide entrar de nuevo para sincronizar.

El indicador de arriba a la derecha: verde *En línea*, azul *N por sincronizar*, ámbar *Sin conexión*, rojo *Error* o *Entrar para sincronizar*.

## Seguridad

La URL y la llave *publishable* no están en el repositorio, pero cualquiera que abra la app publicada puede verlas: son públicas por diseño. Las tablas están cerradas para todos; solo se entra por funciones que toman el hogar de la sesión, nunca de lo que mande el teléfono. Una cuenta sin invitación no ve ni escribe nada.

## Para desarrollar

JavaScript con módulos y Preact. En esta carpeta, con Node 22 o posterior y `.env.local` listo:

```bash
npm run dev       # archivos fuente en http://localhost:5173, sin service worker
npm run build     # app lista para publicar en dist/
npm run preview   # igual que build, y la sirve; aquí sí funciona sin señal
```

| Ruta | Contenido |
|---|---|
| `js/parsers/` | Un lector por tienda |
| `js/reader.js` | PDF o foto → texto |
| `js/match.js`, `js/prices.js`, `js/periods.js` | Asociación, estadísticas y quincenas |
| `js/db.js`, `js/sync.js`, `js/backend.js` | Base local, cola y servidor |
| `js/actions.js`, `js/views-*.js` | Operaciones y pantallas |
| `lib/` | Preact 11 + htm 3, pdf.js 6.5, Tesseract.js 7 |

**Agregar una tienda:** escribe su lector en `js/parsers/` y regístralo en `js/parsers/index.js`, en `STORES` (`js/util.js`) y en la tabla `stores` (`supabase/schema.sql`).

**Recetas (fase siguiente):** `price_records` guarda cantidad y unidad de cada compra, y `products.content_qty` / `content_unit` lo que trae cada pieza (por ejemplo 400 g). Se captura en Precios → producto → Editar.

### Pruebas

```bash
cd tests && npm install
npm test            # lectores, quincenas, precios y asociación
npm run test:config # .env.local llega a la app en desarrollo y en el build; necesita Playwright
npm run test:db     # reglas de la base; necesita PostgreSQL
npm run test:e2e    # flujo completo en Chromium, modo avión incluido; necesita PostgreSQL y Playwright
npm run test:auren  # convivencia con Auren (ver abajo); mismos requisitos
```

### Convivencia con Auren

Mandado no modifica ningún archivo de Auren ni toca sus datos.

- Auren, al actualizarse, vacía la caché del navegador que comparten las apps del mismo sitio. Por eso Mandado guarda sus archivos en IndexedDB, donde esa limpieza no llega.
- Las dos direcciones son distintas (`/budget-tracker/` y `/mandado/`), así que el service worker de una nunca atiende a la otra. `test:auren` lo comprueba; solo corre dentro de `budget-tracker`, donde está Auren.

`DATABASE_URL` apunta a la base de pruebas, **que se borra en cada ejecución** (`postgres://postgres@localhost:5432/mandado_test` si no se indica). El SQL se prueba en un PostgreSQL real; los correos y las sesiones de Supabase se imitan.
