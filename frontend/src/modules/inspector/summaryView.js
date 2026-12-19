function crearLinea(className, textContent) {
  const el = document.createElement("div");
  el.className = className;
  el.textContent = textContent;
  return el;
}

export function renderSummary(container, fields, normalization = null) {
  container.replaceChildren();
  container.classList.remove("summary-partial", "summary-error");

  const faltantes = normalization && Array.isArray(normalization.missing_fields)
    ? normalization.missing_fields
    : [];
  const lineaFaltantes = faltantes.length ? `Faltan: ${faltantes.join(", ")}` : "";

  if (fields.nombres || fields.nombreCompleto) {
    const nombreFull = fields.nombreCompleto ||
      `${fields.nombres || ""} ${fields.apellidoPaterno || ""} ${fields.apellidoMaterno || ""}`.trim();
    const verif = fields.codVerifica != null
      ? `Dígito verificador: ${fields.codVerifica}${fields.codVerificaLetra ? " / " + fields.codVerificaLetra : ""}`
      : "";
    const sub = [verif, lineaFaltantes].filter(Boolean).join(" · ");

    const wrapper = document.createElement("div");
    wrapper.append(
      crearLinea("summary-label", "Persona Natural (RENIEC)"),
      crearLinea("summary-title", nombreFull),
      crearLinea("summary-sub", sub)
    );
    container.appendChild(wrapper);
    container.classList.remove("hidden");
    return;
  }

  if (fields.razonSocial) {
    const sub = [`${fields.estado || ""} • ${fields.condicion || ""}`, lineaFaltantes].filter(Boolean).join(" · ");
    const wrapper = document.createElement("div");
    wrapper.append(
      crearLinea("summary-label", "Contribuyente (SUNAT)"),
      crearLinea("summary-title", fields.razonSocial),
      crearLinea("summary-sub", sub)
    );
    container.appendChild(wrapper);
    container.classList.remove("hidden");
    return;
  }

  container.classList.add("hidden");
}
