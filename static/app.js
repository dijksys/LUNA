(() => {
  let modoActual = "auto";
  let ultimoJson = "";
  let jsonData = null;
  let jsonMinificado = false;
  let jsonColapsado = false;
  let timerCopiaJson = null;

  const form = document.getElementById("form");
  const inputNum = document.getElementById("numero");
  const counter = document.getElementById("counter");
  const btnSubmit = document.getElementById("btn-submit");
  const btnCopy = document.getElementById("btn-copy");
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
    return texto.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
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

  function jsonActivo() {
    if (jsonData === null) return "";
    return jsonMinificado
      ? JSON.stringify(jsonData)
      : JSON.stringify(jsonData, null, 2);
  }

  function formatearBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(2)} KB`;
  }

  function renderJson() {
    if (jsonData === null) return;
    const texto = jsonActivo();
    const lineas = texto.split("\n");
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
    editorMeta.textContent = `${lineas.length} ${lineas.length === 1 ? "línea" : "líneas"} · ${formatearBytes(new Blob([texto]).size)}`;
  }

  function resetearVisorJson(data) {
    jsonData = data;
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

  function renderResumen(data) {
    const summaryBox = document.getElementById("summary-box");

    if (data.nombres) {
      const nombreFull = `${data.nombres} ${data.apellidoPaterno || ""} ${data.apellidoMaterno || ""}`.trim();
      const verif =
        data.codVerifica !== undefined
          ? `Dígito verificador: ${data.codVerifica}${data.codVerificaLetra ? " / " + data.codVerificaLetra : ""}`
          : "";
      summaryBox.innerHTML = `
        <div>
          <div class="summary-label">Persona Natural (RENIEC)</div>
          <div class="summary-title">${nombreFull}</div>
          <div class="summary-sub">${verif}</div>
        </div>`;
      summaryBox.classList.remove("hidden");
      return;
    }

    if (data.razonSocial) {
      summaryBox.innerHTML = `
        <div>
          <div class="summary-label">Contribuyente (SUNAT)</div>
          <div class="summary-title">${data.razonSocial}</div>
          <div class="summary-sub">${data.estado || ""} • ${data.condicion || ""}</div>
        </div>`;
      summaryBox.classList.remove("hidden");
      return;
    }

    summaryBox.classList.add("hidden");
  }

  function renderFoto(payload) {
    const fotoBox = document.getElementById("foto-container");
    if (payload.foto_src) {
      fotoBox.innerHTML = `
        <img src="${payload.foto_src}" alt="Foto" />
        <div>
          <strong style="color:var(--ok-text);">Fotografía detectada</strong>
          <div style="margin-top:2px;">Campo: <code>${payload.foto_campo}</code></div>
        </div>`;
    } else {
      fotoBox.innerHTML = `<span>Sin fotografía adjunta en el payload de respuesta.</span>`;
    }
  }

  function renderTabla(data, camposOficiales) {
    const tbody = document.getElementById("tabla-body");
    tbody.innerHTML = "";
    const oficiales = new Set(camposOficiales || []);

    for (const [k, v] of Object.entries(data)) {
      const esOficial = oficiales.has(k);
      const rawStr = typeof v === "string" ? v : JSON.stringify(v);
      const displayVal = rawStr.length > 160 ? rawStr.slice(0, 160) + "..." : JSON.stringify(v);

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td class="key-cell">${k}</td>
        <td class="val-cell">${displayVal}<button type="button" class="copy-mini">copiar</button></td>
        <td><span class="pill ${esOficial ? "pill-oficial" : "pill-extra"}">${esOficial ? "Oficial" : "Extra"}</span></td>
      `;

      const miniBtn = tr.querySelector(".copy-mini");
      miniBtn.addEventListener("click", () => {
        navigator.clipboard.writeText(rawStr);
        miniBtn.textContent = "ok";
        setTimeout(() => (miniBtn.textContent = "copiar"), 1000);
      });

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

  btnCopy.addEventListener("click", () => {
    if (!ultimoJson) return;
    navigator.clipboard.writeText(ultimoJson);
    btnCopy.textContent = "Copiado";
    setTimeout(() => (btnCopy.textContent = "Copiar JSON"), 1400);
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
    if (jsonData === null) return;
    navigator.clipboard.writeText(jsonActivo());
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
      const data = payload.data || {};

      resultado.classList.remove("hidden");

      const badge = document.getElementById("http-badge");
      const esOk = payload.status >= 200 && payload.status < 300 && data.success !== false && !data.message;
      badge.textContent = `HTTP ${payload.status}`;
      badge.className = `http-badge ${esOk ? "http-ok" : "http-err"}`;
      document.getElementById("endpoint-path").textContent = `/${tipo}/${numero}`;

      renderResumen(data);
      renderFoto(payload);
      renderTabla(data, payload.campos_oficiales);

      ultimoJson = JSON.stringify(data, null, 2);
      resetearVisorJson(data);
    } finally {
      btnSubmit.disabled = false;
      btnSubmit.textContent = "Consultar";
    }
  });
})();
