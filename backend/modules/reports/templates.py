from datetime import datetime


def _clean(value) -> str:
    if value is None:
        return ""
    if isinstance(value, (list, tuple)):
        parts = [_clean(item) for item in value]
        return ", ".join(part for part in parts if part)
    if isinstance(value, dict):
        parts = [_clean(item) for item in value.values()]
        return ", ".join(part for part in parts if part)
    return str(value).strip()


def _dni_rows(fields: dict) -> list:
    codigo = _clean(fields.get("codVerifica"))
    letra = _clean(fields.get("codVerificaLetra"))
    verificador = " / ".join(part for part in (codigo, letra) if part)
    rows = [
        ("Número de DNI", fields.get("dni")),
        ("Dígito Verificador", verificador),
        ("Nombres", fields.get("nombres")),
        ("Apellido Paterno", fields.get("apellidoPaterno")),
        ("Apellido Materno", fields.get("apellidoMaterno")),
        ("Nombre Completo", fields.get("nombreCompleto")),
    ]
    return [(label, _clean(value)) for label, value in rows if _clean(value)]


def _ruc_rows(fields: dict) -> list:
    ubicacion = ", ".join(
        part
        for part in (
            _clean(fields.get("distrito")),
            _clean(fields.get("provincia")),
            _clean(fields.get("departamento")),
        )
        if part
    )
    rows = [
        ("Número de RUC", fields.get("ruc")),
        ("Razón Social", fields.get("razonSocial")),
        ("Nombre Comercial", fields.get("nombreComercial")),
        ("Estado del Contribuyente", fields.get("estado")),
        ("Condición Domiciliaria", fields.get("condicion")),
        ("Dirección Fiscal", fields.get("direccion")),
        ("Ubicación", ubicacion),
        ("Ubigeo", fields.get("ubigeo")),
        ("Teléfonos", fields.get("telefonos")),
        ("Capital", fields.get("capital")),
    ]
    return [(label, _clean(value)) for label, value in rows if _clean(value)]


def build_report_payload(result: dict, emitido_en: datetime | None = None) -> dict:
    normalized = result.get("normalized") or {}
    tipo = normalized.get("tipo", "")
    fields = normalized.get("fields") or {}
    now = emitido_en or datetime.now()
    subtitle = f"Emitido el {now:%d/%m/%Y} a las {now:%H:%M}"
    if result.get("semantic_status") == "partial":
        subtitle += " · Información parcial"

    if tipo == "dni":
        nombre = _clean(fields.get("nombreCompleto"))
        if not nombre:
            nombre = " ".join(
                part
                for part in (
                    _clean(fields.get("nombres")),
                    _clean(fields.get("apellidoPaterno")),
                    _clean(fields.get("apellidoMaterno")),
                )
                if part
            )
        return {
            "title": "FICHA DE IDENTIDAD — PERSONA NATURAL",
            "subtitle": subtitle,
            "headline_label": "TITULAR",
            "headline": nombre or "Sin nombre registrado",
            "document_label": f"DNI: {_clean(fields.get('dni'))}",
            "rows": _dni_rows(fields),
        }

    razon = _clean(fields.get("razonSocial")) or "Sin razón social registrada"
    return {
        "title": "FICHA DE CONTRIBUYENTE — PERSONA JURÍDICA / NATURAL",
        "subtitle": subtitle,
        "headline_label": "ENTIDAD",
        "headline": razon,
        "document_label": f"RUC: {_clean(fields.get('ruc'))}",
        "rows": _ruc_rows(fields),
    }
