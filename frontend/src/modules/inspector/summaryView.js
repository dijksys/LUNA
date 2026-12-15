function crearLinea(className, textContent) {
  const el = document.createElement("div");
  el.className = className;
  el.textContent = textContent;
  return el;
}

export function renderSummary(container, fields) {
  container.replaceChildren();

  if (fields.nombres || fields.nombreCompleto) {
    const nombreFull = fields.nombreCompleto ||
      `${fields.nombres || ""} ${fields.apellidoPaterno || ""} ${fields.apellidoMaterno || ""}`.trim();
    const verif = fields.codVerifica != null
      ? `Dígito verificador: ${fields.codVerifica}${fields.codVerificaLetra ? " / " + fields.codVerificaLetra : ""}`
      : "";

    const wrapper = document.createElement("div");
    wrapper.append(
      crearLinea("summary-label", "Persona Natural (RENIEC)"),
      crearLinea("summary-title", nombreFull),
      crearLinea("summary-sub", verif)
    );
    container.appendChild(wrapper);
    container.classList.remove("hidden");
    return;
  }

  if (fields.razonSocial) {
    const wrapper = document.createElement("div");
    wrapper.append(
      crearLinea("summary-label", "Contribuyente (SUNAT)"),
      crearLinea("summary-title", fields.razonSocial),
      crearLinea("summary-sub", `${fields.estado || ""} • ${fields.condicion || ""}`)
    );
    container.appendChild(wrapper);
    container.classList.remove("hidden");
    return;
  }

  container.classList.add("hidden");
}
