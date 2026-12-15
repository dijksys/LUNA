# LUNA

Inspector y adaptador local agnóstico de proveedores para consultas DNI y RUC, escrito en Python vanilla (solo librería estándar) y HTML/CSS/JavaScript vanilla.

LUNA permite conectar cualquier API REST de consulta de identidad cambiando únicamente variables de entorno: construcción de la petición, autenticación, extracción de datos y mapeo al contrato normalizado. El frontend muestra la tabla del Contrato Normalizado LUNA, el resumen y la fotografía, además del payload crudo del proveedor en un visor JSON.

## Estructura

```
LUNA/
├── adapter.py        # Adaptador HTTP y motor de normalización configurable vía .env
├── server.py         # Servidor HTTP vanilla desacoplado
├── static/
│   ├── index.html    # Interfaz con contrato normalizado y visor de payload crudo
│   ├── app.js        # Lógica de consulta y renderizado en JS vanilla
│   └── styles.css    # Estilos
├── .env.example      # Plantilla de configuración, autenticación y mapeo
├── .gitignore
├── LICENSE
└── README.md
```

## Configuración y ejecución

1. Copia la plantilla y edita `.env`:

   ```bash
   cp .env.example .env
   ```

2. Configura servidor, proveedor, autenticación y mapeos en `.env`:

   ```env
   SERVER_HOST=127.0.0.1
   SERVER_PORT=8000

   PROVIDER_NAME=apisperu
   PROVIDER_BASE_URL=https://dniruc.apisperu.com/api/v1
   PROVIDER_DNI_PATH=/dni/{numero}
   PROVIDER_RUC_PATH=/ruc/{numero}
   PROVIDER_TIMEOUT=10
   PROVIDER_DATA_ROOT=

   PROVIDER_AUTH_TYPE=bearer
   PROVIDER_AUTH_KEY=Authorization
   PROVIDER_AUTH_PREFIX=Bearer
   PROVIDER_TOKEN=tu_token_aqui

   MAP_DNI_DOCUMENTO=dni
   MAP_DNI_NOMBRES=nombres
   MAP_DNI_APELLIDO_PATERNO=apellidoPaterno
   MAP_DNI_APELLIDO_MATERNO=apellidoMaterno
   MAP_DNI_NOMBRE_COMPLETO=nombreCompleto,nombresCompletos
   MAP_DNI_COD_VERIFICA=codVerifica
   MAP_DNI_COD_VERIFICA_LETRA=codVerificaLetra
   MAP_DNI_FOTO=foto,imagen,photo,picture
   ```

   Las variables `MAP_RUC_*` siguen el mismo esquema; consulta `.env.example` para la lista completa.

3. Inicia el servidor:

   ```bash
   python3 server.py
   ```

4. Abre <http://127.0.0.1:8000> en el navegador.

## Adaptar otro proveedor

Solo cambia las variables `PROVIDER_*` y `MAP_*` en `.env`, sin tocar código. Ejemplo para un proveedor con autenticación por query. Aquí la clave `token` actúa como **nombre del parámetro** de autenticación en la URL (el valor real siempre se toma de `PROVIDER_TOKEN`):

```env
PROVIDER_NAME=apisnet
PROVIDER_BASE_URL=https://api.apis.net.pe/v1
PROVIDER_DNI_PATH=/dni?numero={numero}
PROVIDER_RUC_PATH=/ruc?numero={numero}
PROVIDER_DATA_ROOT=result.persona
PROVIDER_AUTH_TYPE=query
PROVIDER_AUTH_KEY=token
PROVIDER_AUTH_PREFIX=
PROVIDER_TOKEN=tu_token_aqui

MAP_DNI_DOCUMENTO=numeroDocumento
MAP_DNI_NOMBRES=nombres
MAP_DNI_APELLIDO_PATERNO=apellidoPaterno
MAP_DNI_APELLIDO_MATERNO=apellidoMaterno
MAP_DNI_NOMBRE_COMPLETO=nombreCompleto
```

Notas:

- `PROVIDER_AUTH_TYPE` acepta `bearer`, `query`, `header` o `none`.
- Cada `MAP_*` acepta varios alias separados por coma; se usa el primer valor no vacío encontrado.
- `PROVIDER_DATA_ROOT` admite rutas anidadas con puntos, por ejemplo `data` o `result.persona`.
- Si el documento no viene en la respuesta, el adaptador lo rellena con el número consultado. Si falta `nombreCompleto` en DNI, se calcula a partir de nombres y apellidos. Ambos casos se marcan como `computed` / `calculado`.
