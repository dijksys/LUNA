from dataclasses import dataclass, field
import os
from pathlib import Path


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
        if raw:
            aliases = [item.strip() for item in raw.split(",") if item.strip()]
        else:
            aliases = []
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
    dni_map: dict = field(default_factory=lambda: dict(DEFAULT_DNI_ALIASES))
    ruc_map: dict = field(default_factory=lambda: dict(DEFAULT_RUC_ALIASES))
    app_author_name: str = ""
    app_author_url: str = ""
    app_repo_name: str = ""
    app_repo_url: str = ""

    @classmethod
    def from_env(cls) -> "AppConfig":
        return cls(
            server_host=os.getenv("SERVER_HOST", "127.0.0.1").strip(),
            server_port=int(os.getenv("SERVER_PORT", "8000") or "8000"),
            provider_name=os.getenv("PROVIDER_NAME", "desconocido").strip() or "desconocido",
            provider_base_url=os.getenv("PROVIDER_BASE_URL", "").strip().rstrip("/"),
            provider_dni_path=os.getenv("PROVIDER_DNI_PATH", "/dni/{numero}").strip(),
            provider_ruc_path=os.getenv("PROVIDER_RUC_PATH", "/ruc/{numero}").strip(),
            provider_timeout=float(os.getenv("PROVIDER_TIMEOUT", "10") or "10"),
            provider_auth_type=os.getenv("PROVIDER_AUTH_TYPE", "bearer").strip().lower(),
            provider_auth_key=os.getenv("PROVIDER_AUTH_KEY", "Authorization").strip(),
            provider_auth_prefix=os.getenv("PROVIDER_AUTH_PREFIX", "Bearer").strip(),
            provider_token=os.getenv("PROVIDER_TOKEN", "").strip(),
            provider_data_root=os.getenv("PROVIDER_DATA_ROOT", "").strip(),
            dni_map=_parse_map(DNI_ENV_MAP, DEFAULT_DNI_ALIASES),
            ruc_map=_parse_map(RUC_ENV_MAP, DEFAULT_RUC_ALIASES),
            app_author_name=os.getenv("APP_AUTHOR_NAME", "").strip(),
            app_author_url=os.getenv("APP_AUTHOR_URL", "").strip(),
            app_repo_name=os.getenv("APP_REPO_NAME", "").strip(),
            app_repo_url=os.getenv("APP_REPO_URL", "").strip(),
        )
