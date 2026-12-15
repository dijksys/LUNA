(() => {
  let modoActual = "auto";
  let ultimoNormalizado = "";
  let rawData = null;
  let jsonMinificado = false;
  let jsonColapsado = false;
  let timerCopiaJson = null;

  const form = document.getElementById("form");
  const inputNum = document.getElementById("numero");
  const counter = document.getElementById("counter");
  const btnSubmit = document.getElementById("btn-submit");
  const btnCopyNorm = document.getElementById("btn-copy-norm");
  const resultado = document.getElementById("resultado");
  const jsonViewer = document.getElementById("json-viewer");
  const editorBody = document.querySelector(".editor-body");
  const editorMeta = document.querySelector(".editor-meta");
  const btnFormat = document.getElementById("btn-format");
  const btnCollapse = document.getElementById("btn-collapse");
  const btnJsonCopy = document.getElementById("btn-json-copy");

  function actualizarContador() {
    const len = inputNum.value.length;
    const target = modoActual === "ruc" ? 11 : modoActual === "dni" ? 8 : len > 8 ? 11 : 8;
    counter.textContent = `${len}/${target}`;
  }

  function escaparHtml(texto) {
    return String(texto).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[c]));
  }

  function resaltarLinea(linea) {
    return linea.replace(
      /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g,
      (match) => {
        let cls = "j-num";
        if (/^"/.test(match)) {
          cls = /:$/.test(match) ? "j-key" : "j-str";
        } else if (match === "null") {
          cls = "j-null";
        } else if (match === "true" || match === "false") {
          cls = "j-bool";
        }
        return `<span class="${cls}">${escaparHtml(match)}</span>`;
      }
    );
  }

  function rawActivo() {
    if (rawData === null) return "";
    return jsonMinificado
      ? JSON.stringify(rawData)
      : JSON.stringify(rawData, null, 2);
  }

  function formatearBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(2)} KB`;
  }

  function renderJson() {
    const texto = rawActivo();
    const lineas = texto ? texto.split("\n") : ["(sin payload)"];
    const fragmento = document.createDocumentFragment();

    lineas.forEach((linea, i) => {
      const fila = document.createElement("div");
      fila.className = "json-line";

      const gutter = document.createElement("span");
      gutter.className = "json-gutter";
      gutter.textContent = i + 1;

      const contenido = document.createElement("span");
      contenido.className = "json-content";
      contenido.innerHTML = resaltarLinea(linea) || " ";

      fila.append(gutter, contenido);
      fragmento.appendChild(fila);
    });

    editorBody.replaceChildren(fragmento);
    editorMeta.textContent = `${lineas.length} ${lineas.length === 1 ? "línea" : "líneas"} · ${formatearBytes(new Blob([texto || ""]).size)}`;
  }

  function resetearVisorJson(raw) {
    rawData = raw;
    jsonMinificado = false;
    jsonColapsado = false;
    clearTimeout(timerCopiaJson);

    jsonViewer.classList.remove("collapsed");
    btnFormat.textContent = "Formateado";
    btnCollapse.textContent = "Colapsar";
    btnCollapse.setAttribute("aria-expanded", "true");
    btnJsonCopy.textContent = "Copiar";
    renderJson();
  }

  function renderResumen(fields) {
    const summaryBox = document.getElementById("summary-box");

    if (fields.nombres || fields.nombreCompleto) {
      const nombreFull = fields.nombreCompleto ||
        `${fields.nombres || ""} ${fields.apellidoPaterno || ""} ${fields.apellidoMaterno || ""}`.trim();
      const verif =
        fields.codVerifica != null
          ? `Dígito verificador: ${fields.codVerifica}${fields.codVerificaLetra ? " / " + fields.codVerificaLetra : ""}`
          : "";
      summaryBox.innerHTML = `
        <div>
          <div class="summary-label">Persona Natural (RENIEC)</div>
          <div class="summary-title">${escaparHtml(nombreFull)}</div>
          <div class="summary-sub">${escaparHtml(verif)}</div>
        </div>`;
      summaryBox.classList.remove("hidden");
      return;
    }

    if (fields.razonSocial) {
      summaryBox.innerHTML = `
        <div>
          <div class="summary-label">Contribuyente (SUNAT)</div>
          <div class="summary-title">${escaparHtml(fields.razonSocial)}</div>
          <div class="summary-sub">${escaparHtml(fields.estado || "")} • ${escaparHtml(fields.condicion || "")}</div>
        </div>`;
      summaryBox.classList.remove("hidden");
      return;
    }

    summaryBox.classList.add("hidden");
  }

  function renderFoto(normalized) {
    const fotoBox = document.getElementById("foto-container");
    const fields = normalized.fields || {};
    if (fields.foto) {
      fotoBox.innerHTML = `
        <img src="${escaparHtml(fields.foto)}" alt="Foto" />
        <div>
          <strong style="color:var(--ok-text);">Fotografía detectada</strong>
          <div style="margin-top:2px;">Campo: <code>${escaparHtml(normalized.foto_campo || "foto")}</code></div>
        </div>`;
    } else {
      fotoBox.innerHTML = `<span>Sin fotografía adjunta en el payload de respuesta.</span>`;
    }
  }

  function renderTabla(fields, mappings) {
    const tbody = document.getElementById("tabla-body");
    tbody.innerHTML = "";

    for (const [k, v] of Object.entries(fields)) {
      const esNull = v === null || v === undefined;
      const rawStr = esNull ? "" : typeof v === "string" ? v : JSON.stringify(v);
      const display = esNull ? "null" : rawStr.length > 160 ? rawStr.slice(0, 160) + "..." : rawStr;
      const origen = mappings ? mappings[k] : null;

      const tr = document.createElement("tr");

      const tdKey = document.createElement("td");
      tdKey.className = "key-cell";
      tdKey.textContent = k;

      const tdVal = document.createElement("td");
      tdVal.className = esNull ? "val-cell val-null" : "val-cell";
      tdVal.textContent = display;
      if (!esNull) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "copy-mini";
        btn.textContent = "copiar";
        btn.addEventListener("click", () => {
          navigator.clipboard.writeText(rawStr);
          btn.textContent = "ok";
          setTimeout(() => (btn.textContent = "copiar"), 1000);
        });
        tdVal.appendChild(btn);
      }

      const tdOrig = document.createElement("td");
      const pill = document.createElement("span");
      if (origen === "computed") {
        pill.className = "pill pill-computed";
        pill.textContent = "calculado";
      } else if (origen) {
        pill.className = "pill pill-origin";
        pill.textContent = `← ${origen}`;
      } else {
        pill.className = "pill pill-none";
        pill.textContent = "sin dato";
      }
      tdOrig.appendChild(pill);

      tr.append(tdKey, tdVal, tdOrig);
      tbody.appendChild(tr);
    }
  }

  document.querySelectorAll(".segmented button").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".segmented button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      modoActual = btn.dataset.mode;
      actualizarContador();
      inputNum.focus();
    });
  });

  inputNum.addEventListener("input", () => {
    inputNum.value = inputNum.value.replace(/\D/g, "");
    actualizarContador();
  });

  btnCopyNorm.addEventListener("click", () => {
    if (!ultimoNormalizado) return;
    navigator.clipboard.writeText(ultimoNormalizado);
    btnCopyNorm.textContent = "Copiado";
    setTimeout(() => (btnCopyNorm.textContent = "Copiar Normalizado"), 1400);
  });

  btnFormat.addEventListener("click", () => {
    jsonMinificado = !jsonMinificado;
    btnFormat.textContent = jsonMinificado ? "Minificado" : "Formateado";
    renderJson();
  });

  btnCollapse.addEventListener("click", () => {
    jsonColapsado = !jsonColapsado;
    jsonViewer.classList.toggle("collapsed", jsonColapsado);
    btnCollapse.textContent = jsonColapsado ? "Expandir" : "Colapsar";
    btnCollapse.setAttribute("aria-expanded", String(!jsonColapsado));
  });

  btnJsonCopy.addEventListener("click", () => {
    if (rawData === null) return;
    navigator.clipboard.writeText(rawActivo());
    btnJsonCopy.textContent = "Copiado";
    clearTimeout(timerCopiaJson);
    timerCopiaJson = setTimeout(() => (btnJsonCopy.textContent = "Copiar"), 1400);
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const numero = inputNum.value.trim();
    if (!numero) return;

    const tipo = modoActual === "auto" ? (numero.length === 11 ? "ruc" : "dni") : modoActual;

    btnSubmit.disabled = true;
    btnSubmit.textContent = "Consultando...";

    try {
      const params = new URLSearchParams({ tipo, numero });
      const res = await fetch(`/api/consultar?${params.toString()}`);
      const payload = await res.json();
      const normalized = payload.normalized;
      const fields = normalized && normalized.fields ? normalized.fields : {};

      resultado.classList.remove("hidden");

      const badge = document.getElementById("http-badge");
      const esOk = payload.status >= 200 && payload.status < 300 && normalized !== null;
      badge.textContent = `HTTP ${payload.status}`;
      badge.className = `http-badge ${esOk ? "http-ok" : "http-err"}`;
      document.getElementById("provider-badge").textContent = payload.provider || "proveedor";
      document.getElementById("endpoint-path").textContent = payload.endpoint || "/";

      renderResumen(fields);
      renderFoto(normalized || { fields: {} });
      renderTabla(fields, normalized ? normalized.mappings : {});

      ultimoNormalizado = normalized ? JSON.stringify(normalized, null, 2) : "";
      resetearVisorJson(payload.raw !== undefined ? payload.raw : payload);
    } finally {
      btnSubmit.disabled = false;
      btnSubmit.textContent = "Consultar";
    }
  });
})();
