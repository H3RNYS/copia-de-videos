# MoneyPrinterTurbo · Interfaz para GitHub Pages

Interfaz web estática (HTML, CSS y JavaScript sin paso de compilación) para crear
vídeos cortos con IA usando **tu propio backend** de
[MoneyPrinterTurbo](https://github.com/harry0703/MoneyPrinterTurbo).

> **Importante:** GitHub Pages solo aloja la interfaz. GitHub Pages no ejecuta
> Python ni FFmpeg, así que la generación ocurre en el backend que configures
> (tu PC, un servidor, Docker o un túnel HTTPS). «Ilimitado» significa que esta
> aplicación no impone cuotas: puedes lanzar tantas tareas como quieras y solo
> dependes de los límites o costes de los proveedores configurados en tu backend
> (LLM, TTS, Pexels/Pixabay, proveedores de vídeo con IA, etc.).

## Qué incluye

- `docs/`: el frontend que se publica en GitHub Pages.
  - `index.html`, `styles.css`, `config.js` y `js/*.js`.
  - `assets/logo.svg` y `.nojekyll`.
- `.github/workflows/pages.yml`: despliegue automático de `docs/` en GitHub Pages.
- `MoneyPrinterTurbo/`: copia local de referencia del backend upstream (ignorada
  por git para no publicar el backend ni sus fuentes en Pages). Puedes usar esta
  copia o clonar el proyecto original.

## 1. Publicar la interfaz en GitHub Pages

1. Sube este repositorio a GitHub (rama `main`).
2. En el repositorio, entra en **Settings → Pages** y elige **GitHub Actions**
   como origen (Source).
3. Si el flujo no se inicia solo, ejecuta manualmente
   **Actions → Deploy GitHub Pages → Run workflow**.
4. La web quedará en `https://TU_USUARIO.github.io/NOMBRE_DEL_REPO/`
   (por ejemplo, `https://h3rnys.github.io/copia-de-videos/`).

El **origen** de la página es `https://TU_USUARIO.github.io` (sin barra final y
sin el nombre del repositorio). Lo necesitarás para configurar CORS en el
backend. Puedes verlo en la propia interfaz dentro de **Conexión**.

### Configurar una URL de backend por defecto (opcional)

Edita `docs/config.js`:

```js
window.MPT_PAGES_CONFIG = {
  defaultBaseUrl: "https://mi-backend.ejemplo.com",
  appName: "MoneyPrinterTurbo",
};
```

- `defaultBaseUrl` se usa si el visitante aún no ha guardado una URL en su
  navegador. Déjalo vacío para que cada persona escriba la suya.
- **Nunca** escribas claves de proveedores (LLM, Pexels, etc.) ni `app.api_key`
  en `config.js` ni en ningún archivo de `docs/`: todo lo que hay en `docs/` es
  público. Las claves van únicamente en el backend (`config.toml`).

## 2. Arrancar el backend MoneyPrinterTurbo

La forma más rápida es con Docker. Desde `MoneyPrinterTurbo/`:

```bash
cp config.example.toml config.toml
# Edita config.toml: proveedor y clave del LLM, claves de material
# (por ejemplo pexels_api_keys), y opcionalmente app.api_key.
docker compose up -d api
```

La API queda en `http://127.0.0.1:8080` (documentación interactiva en
`/docs`). El contenedor `api` es el que expone la API HTTP; el servicio `webui`
(Streamlit) no es necesario para esta interfaz.

### Permitir el origen de GitHub Pages (CORS)

El backend rechaza peticiones de navegador procedentes de orígenes que no estén
en la lista blanca. Arranca la API definiendo `CORS_ALLOWED_ORIGINS` con el
origen exacto de tu Pages (solo `https://usuario.github.io`, sin ruta):

```bash
CORS_ALLOWED_ORIGINS=https://TU_USUARIO.github.io python main.py
```

Para varias direcciones, sepáralas con comas, por ejemplo:

```bash
CORS_ALLOWED_ORIGINS=https://TU_USUARIO.github.io,http://localhost:8000
```

Con Docker, una variable exportada en tu terminal no entra sola en el
contenedor. Crea un `docker-compose.override.yml` junto a `docker-compose.yml`:

```yaml
services:
  api:
    environment:
      - CORS_ALLOWED_ORIGINS=https://TU_USUARIO.github.io
```

y ejecuta `docker compose up -d api`. Si usas un proxy inverso o un túnel,
asegúrate de reenviar la cabecera `Host`/esquema correctamente o declara el
origen público en `CORS_ALLOWED_ORIGINS`.

### HTTPS y acceso desde Internet

- Si esta página se sirve por HTTPS (GitHub Pages), el navegador bloqueará un
  backend `http://` público por contenido mixto. Publica la API con HTTPS
  (VPS con proxy inverso, túnel tipo Cloudflare Tunnel, etc.).
- `http://127.0.0.1:8080` suele estar exento en Chrome/Edge cuando el backend
  corre en la misma máquina, pero no en todos los navegadores; si tu navegador
  lo bloquea, expón el backend por HTTPS.
- El backend incluye un **límite de tamaño y origen** pensado para uso local;
  no lo publiques abierto a Internet sin protegerlo.

### Proteger la API con API key (recomendado si es pública)

En `MoneyPrinterTurbo/config.toml`:

```toml
[app]
api_key = "una-clave-larga-y-aleatoria"
```

Después pulsa **Conexión** en la interfaz e introduce esa misma clave en
**API key del backend**. La web la enviará en la cabecera `x-api-key` y la
guardará solo en tu navegador (`localStorage` si marcas «Recordar», o
`sessionStorage` si lo desmarcas). Las descargas de vídeo también se piden con
esa cabecera y se reproducen mediante blobs locales, para que la API key no
aparezca en la URL.

## 3. Usar la interfaz

1. Abre la página de GitHub Pages y pulsa **Conexión** (o escribe la URL en el
   aviso inicial).
2. Introduce la URL del backend, por ejemplo `https://mi-backend.ejemplo.com`, y
   la API key si la configuraste. Pulsa **Probar conexión** y luego
   **Guardar y conectar**.
3. Escribe el **tema** del vídeo (es lo único obligatorio). Opcionalmente:
   - Pulsa **Generar guion con IA** (`POST /api/v1/scripts`) o escribe tu guion.
   - Pulsa **Generar palabras clave** (`POST /api/v1/terms`) o escríbelas
     separadas por comas.
   - Ajusta voz, música, subtítulos, formato (9:16, 16:9, 1:1), duración de
     clips, fuente del material y opciones avanzadas.
4. Pulsa **Generar vídeo con IA**. La web llama a `POST /api/v1/videos` y
   consulta el estado de la tarea cada 1,5 s (`GET /api/v1/tasks/{id}`):
   - Verás el porcentaje, las etapas (preparación, guion, términos, voz,
     subtítulos, materiales y renderizado) y los avisos/errores.
   - Si el material se genera con un proveedor remoto de IA, la tarjeta indica
     que puede tardar varios minutos.
   - Al terminar, los vídeos se descargan como blob y se muestran con
     reproductor y botones **Descargar** / **Abrir**.
5. El **Historial** lista las tareas del backend (`GET /api/v1/tasks`), permite
   abrirlas de nuevo y borrarlas (`DELETE /api/v1/tasks/{id}`). Las tareas se
   ejecutan en el backend aunque cierres la página; al volver se recupera la
   última tarea vista si sigue existiendo.

### Fuentes de material

- **Vídeo de stock:** Pexels, Pixabay, Coverr, Aigei. Requieren sus claves en
  el backend las que corresponda.
- **Generación con IA:** OpenAI-compatible Image API, WaveSpeed, Volcengine
  Seedance, MiniMax, OfoxAI, Modelflare, HiAPI, Infistar, MuAPI, useapi,
  Yir, ImagineArt, Shengsuan Cloud, Jalapeno Cloud. Necesitan la clave del
  proveedor en `config.toml` y suelen tener coste por uso.
- **Archivos locales:** `local` usa los archivos que hayas preparado en el
  backend.

Las fuentes **Aigei, Modelflare, HiAPI, Yir e ImagineArt** exigen una
confirmación explícita de posible cargo (`confirm_*_charge`). La interfaz te
muestra un diálogo de confirmación antes de enviar la tarea con esa fuente; si
cancelas, no se envía ninguna petición.

## Solución de problemas

- **«No se pudo contactar con el backend» / error de CORS:** comprueba que la
  URL sea correcta, que el backend esté encendido, que `CORS_ALLOWED_ORIGINS`
  incluya exactamente `https://TU_USUARIO.github.io` y que el backend sea HTTPS
  si la página es HTTPS. En Docker, verifica que la variable esté dentro del
  servicio `api`.
- **«API key inválida o ausente» (401):** introduce en «Conexión» el mismo valor
  de `app.api_key` de `config.toml`. Si no configuraste `api_key`, deja el campo
  vacío.
- **«El backend rechazó este origen» (403):** el origen de la página no está en
  `CORS_ALLOWED_ORIGINS`. Añádelo sin ruta ni barra final y reinicia la API.
- **«La tarea sigue en ejecución» (409) al borrar:** espera a que la tarea
  termine o falle; el backend no permite borrar tareas activas.
- **La vista previa del vídeo no carga:** la interfaz intenta descargar el
  archivo con `x-api-key` y reproducirlo como blob. Si falla, muestra un enlace
  para abrirlo directamente; revisa la API key, el tamaño del archivo o CORS.
- **Error de generación:** la tarjeta de tarea muestra `failed_stage` y `error`.
  Los fallos más comunes son claves de proveedor ausentes, límites del
  proveedor o falta de material para las palabras clave.

## Referencia rápida de la API usada

| Uso | Método y ruta |
| --- | --- |
| Comprobar vida | `GET /ping` |
| Generar guion | `POST /api/v1/scripts` |
| Generar palabras clave | `POST /api/v1/terms` |
| Crear tarea de vídeo | `POST /api/v1/videos` |
| Listar tareas | `GET /api/v1/tasks?page=1&page_size=20` |
| Consultar tarea | `GET /api/v1/tasks/{task_id}` |
| Borrar tarea | `DELETE /api/v1/tasks/{task_id}` |
| Descargar/ver vídeo | URLs `tasks/...` devueltas en `videos` / `combined_videos` |

Todas las respuestas de `/api/v1/*` van envueltas en `{status, data, message}`.
La cabecera `x-api-key` es opcional y solo se necesita si el backend tiene
`app.api_key`.
