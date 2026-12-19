from dataclasses import dataclass, field
import math
import os
from pathlib import Path
import urllib.parse


DEFAULT_DNI_ALIASES = {
    "dni": ["dni"],
    "nombres": ["nombres"],
    "apellidoPaterno": ["apellidoPaterno"],
    "apellidoMaterno": ["apellidoMaterno"],
    "nombreCompleto": ["nombreCompleto"],
    "codVerifica": ["codVerifica"],
    "codVerificaLetra": ["codVerificaLetra"],
}

DEFAULT_RUC_ALIASES = {
    "ruc": ["ruc"],
    "razonSocial": ["razonSocial"],
    "nombreComercial": ["nombreComercial"],
    "estado": ["estado"],
    "condicion": ["condicion"],
    "direccion": ["direccion"],
    "departamento": ["departamento"],
    "provincia": ["provincia"],
    "distrito": ["distrito"],
    "ubigeo": ["ubigeo"],
    "telefonos": ["telefonos"],
    "capital": ["capital"],
}

DNI_ENV_MAP = {
    "dni": "MAP_DNI_DOCUMENTO",
    "nombres": "MAP_DNI_NOMBRES",
    "apellidoPaterno": "MAP_DNI_APELLIDO_PATERNO",
    "apellidoMaterno": "MAP_DNI_APELLIDO_MATERNO",
    "nombreCompleto": "MAP_DNI_NOMBRE_COMPLETO",
    "codVerifica": "MAP_DNI_COD_VERIFICA",
    "codVerificaLetra": "MAP_DNI_COD_VERIFICA_LETRA",
}

RUC_ENV_MAP = {
    "ruc": "MAP_RUC_DOCUMENTO",
    "razonSocial": "MAP_RUC_RAZON_SOCIAL",
    "nombreComercial": "MAP_RUC_NOMBRE_COMERCIAL",
    "estado": "MAP_RUC_ESTADO",
    "condicion": "MAP_RUC_CONDICION",
    "direccion": "MAP_RUC_DIRECCION",
    "departamento": "MAP_RUC_DEPARTAMENTO",
    "provincia": "MAP_RUC_PROVINCIA",
    "distrito": "MAP_RUC_DISTRITO",
    "ubigeo": "MAP_RUC_UBIGEO",
    "telefonos": "MAP_RUC_TELEFONOS",
    "capital": "MAP_RUC_CAPITAL",
}


class ConfigError(Exception):
    pass


def load_dotenv(filepath: Path) -> None:
    if not filepath.is_file():
        return
    for raw_line in filepath.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def _parse_map(env_map: dict, defaults: dict) -> dict:
    result = {}
    for canonical, env_name in env_map.items():
        raw = os.getenv(env_name, "").strip()
        aliases = []
        if raw:
            for item in raw.split(","):
                alias = item.strip()
                if alias and alias not in aliases:
                    aliases.append(alias)
        result[canonical] = aliases or list(defaults[canonical])
    return result


@dataclass
class AppConfig:
    server_host: str = "127.0.0.1"
    server_port: int = 8000
    provider_name: str = "desconocido"
    provider_base_url: str = ""
    provider_dni_path: str = "/dni/{numero}"
    provider_ruc_path: str = "/ruc/{numero}"
    provider_timeout: float = 10.0
    provider_auth_type: str = "bearer"
    provider_auth_key: str = "Authorization"
    provider_auth_prefix: str = "Bearer"
    provider_token: str = ""
    provider_data_root: str = ""
    provider_max_concurrent_requests: int = 4
    provider_health_path: str = ""
    provider_health_auth_required: bool = False
    dni_map: dict = field(default_factory=lambda: dict(DEFAULT_DNI_ALIASES))
    ruc_map: dict = field(default_factory=lambda: dict(DEFAULT_RUC_ALIASES))
    app_author_name: str = ""
    app_author_url: str = ""
    app_repo_name: str = ""
    app_repo_url: str = ""
    parse_errors: list = field(default_factory=list, repr=False)

    @classmethod
    def from_env(cls) -> "AppConfig":
        parse_errors = []

        port_raw = os.getenv("SERVER_PORT", "8000").strip() or "8000"
        try:
            server_port = int(port_raw)
        except ValueError:
            server_port = 8000
            parse_errors.append("[CONFIG ERROR] SERVER_PORT debe ser un entero entre 1 y 65535.")

        timeout_raw = os.getenv("PROVIDER_TIMEOUT", "10").strip() or "10"
        try:
            provider_timeout = float(timeout_raw)
        except ValueError:
            provider_timeout = 10.0
            parse_errors.append(
                "[CONFIG ERROR] PROVIDER_TIMEOUT debe ser un número mayor que 0 y menor o igual a 120."
            )

        concurrency_raw = os.getenv("PROVIDER_MAX_CONCURRENT_REQUESTS", "4").strip() or "4"
        try:
            max_concurrent = int(concurrency_raw)
        except ValueError:
            max_concurrent = 4
            parse_errors.append(
                "[CONFIG ERROR] PROVIDER_MAX_CONCURRENT_REQUESTS debe ser un entero entre 1 y 16."
            )

        bool_true = {"true", "1", "yes", "on"}
        bool_false = {"false", "0", "no", "off", ""}
        health_auth_raw = os.getenv("PROVIDER_HEALTH_AUTH_REQUIRED", "").strip().lower()
        if health_auth_raw in bool_true:
            health_auth_required = True
        elif health_auth_raw in bool_false:
            health_auth_required = False
        else:
            health_auth_required = False
            parse_errors.append(
                "[CONFIG ERROR] PROVIDER_HEALTH_AUTH_REQUIRED debe ser un valor booleano (true/false)."
            )

        return cls(
            server_host=os.getenv("SERVER_HOST", "127.0.0.1").strip(),
            server_port=server_port,
            provider_name=os.getenv("PROVIDER_NAME", "desconocido").strip() or "desconocido",
            provider_base_url=os.getenv("PROVIDER_BASE_URL", "").strip().rstrip("/"),
            provider_dni_path=os.getenv("PROVIDER_DNI_PATH", "/dni/{numero}").strip(),
            provider_ruc_path=os.getenv("PROVIDER_RUC_PATH", "/ruc/{numero}").strip(),
            provider_timeout=provider_timeout,
            provider_auth_type=os.getenv("PROVIDER_AUTH_TYPE", "bearer").strip().lower(),
            provider_auth_key=os.getenv("PROVIDER_AUTH_KEY", "Authorization").strip(),
            provider_auth_prefix=os.getenv("PROVIDER_AUTH_PREFIX", "Bearer").strip(),
            provider_token=os.getenv("PROVIDER_TOKEN", "").strip(),
            provider_data_root=os.getenv("PROVIDER_DATA_ROOT", "").strip(),
            provider_max_concurrent_requests=max_concurrent,
            provider_health_path=os.getenv("PROVIDER_HEALTH_PATH", "").strip(),
            provider_health_auth_required=health_auth_required,
            dni_map=_parse_map(DNI_ENV_MAP, DEFAULT_DNI_ALIASES),
            ruc_map=_parse_map(RUC_ENV_MAP, DEFAULT_RUC_ALIASES),
            app_author_name=os.getenv("APP_AUTHOR_NAME", "").strip(),
            app_author_url=os.getenv("APP_AUTHOR_URL", "").strip(),
            app_repo_name=os.getenv("APP_REPO_NAME", "").strip(),
            app_repo_url=os.getenv("APP_REPO_URL", "").strip(),
            parse_errors=list(parse_errors),
        )

    def validate(self) -> tuple[list, list]:
        errors = list(self.parse_errors)
        warnings = []

        if not str(self.server_host or "").strip():
            errors.append("[CONFIG ERROR] SERVER_HOST no puede estar vacío.")
        elif str(self.server_host).strip().lower() not in ("127.0.0.1", "localhost", "::1"):
            warnings.append(
                "[CONFIG WARNING] SERVER_HOST no es local; el servidor escuchará en una interfaz pública."
            )

        if isinstance(self.server_port, bool) or not isinstance(self.server_port, int) or not 1 <= self.server_port <= 65535:
            message = "[CONFIG ERROR] SERVER_PORT debe ser un entero entre 1 y 65535."
            if message not in errors:
                errors.append(message)

        if self.provider_base_url:
            parsed = urllib.parse.urlsplit(self.provider_base_url)
            if (
                parsed.scheme not in ("http", "https")
                or not parsed.hostname
                or parsed.username is not None
                or parsed.password is not None
                or " " in parsed.netloc
            ):
                errors.append(
                    "[CONFIG ERROR] PROVIDER_BASE_URL debe ser una URL HTTP/HTTPS absoluta válida sin credenciales embebidas."
                )
        else:
            warnings.append("[CONFIG WARNING] PROVIDER_BASE_URL no está configurado.")

        for variable, value in (
            ("PROVIDER_DNI_PATH", self.provider_dni_path),
            ("PROVIDER_RUC_PATH", self.provider_ruc_path),
        ):
            path = str(value or "")
            if (
                "{numero}" not in path
                or any(ch.isspace() for ch in path)
                or not (path.startswith("/") or path.startswith(("http://", "https://")))
            ):
                errors.append(
                    f"[CONFIG ERROR] {variable} debe ser una ruta válida que contenga el marcador {{numero}}."
                )

        if (
            isinstance(self.provider_timeout, bool)
            or not isinstance(self.provider_timeout, (int, float))
            or not math.isfinite(self.provider_timeout)
            or not 0 < self.provider_timeout <= 120
        ):
            message = "[CONFIG ERROR] PROVIDER_TIMEOUT debe ser un número mayor que 0 y menor o igual a 120."
            if message not in errors:
                errors.append(message)

        if (
            isinstance(self.provider_max_concurrent_requests, bool)
            or not isinstance(self.provider_max_concurrent_requests, int)
            or not 1 <= self.provider_max_concurrent_requests <= 16
        ):
            message = "[CONFIG ERROR] PROVIDER_MAX_CONCURRENT_REQUESTS debe ser un entero entre 1 y 16."
            if message not in errors:
                errors.append(message)

        if not isinstance(self.provider_health_auth_required, bool):
            message = "[CONFIG ERROR] PROVIDER_HEALTH_AUTH_REQUIRED debe ser un valor booleano (true/false)."
            if message not in errors:
                errors.append(message)

        health_path = str(self.provider_health_path or "")
        if health_path and (
            any(ch.isspace() for ch in health_path)
            or not health_path.startswith("/")
            or health_path.startswith("//")
            or "://" in health_path
            or "{numero}" in health_path
            or "?" in health_path
            or "#" in health_path
        ):
            errors.append(
                "[CONFIG ERROR] PROVIDER_HEALTH_PATH debe ser una ruta relativa válida sin {numero} ni credenciales."
            )

        if self.provider_auth_type not in ("bearer", "header", "query", "none"):
            errors.append(
                "[CONFIG ERROR] PROVIDER_AUTH_TYPE debe ser bearer, header, query o none."
            )
        elif self.provider_auth_type != "none":
            if not str(self.provider_auth_key or "").strip():
                errors.append(
                    "[CONFIG ERROR] PROVIDER_AUTH_KEY no puede estar vacío para el método de autenticación seleccionado."
                )
            if not self.provider_token or self.provider_token == "tu_token_aqui":
                warnings.append(
                    "[CONFIG WARNING] PROVIDER_TOKEN no está configurado; el proveedor puede rechazar las consultas."
                )

        for name, mapping in (("MAP_DNI_*", self.dni_map), ("MAP_RUC_*", self.ruc_map)):
            if not isinstance(mapping, dict) or not mapping:
                errors.append(f"[CONFIG ERROR] {name} no contiene mapeos válidos.")
                continue
            for canonical, aliases in mapping.items():
                if not aliases or not any(str(alias).strip() for alias in aliases):
                    warnings.append(
                        f"[CONFIG WARNING] El mapeo de {canonical} en {name} usa los alias predeterminados."
                    )

        return errors, warnings
