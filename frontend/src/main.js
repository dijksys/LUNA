import { consultarIdentidad } from "./services/identityApi.js";
import { initSearchForm } from "./modules/search/searchForm.js";
import { renderSummary } from "./modules/inspector/summaryView.js";
import { renderContractTable } from "./modules/inspector/contractTable.js";
import { createJsonEditorView } from "./modules/inspector/jsonEditorView.js";

const resultado = document.getElementById("resultado");
const providerBadge = document.getElementById("provider-badge");
const httpBadge = document.getElementById("http-badge");
const endpointPath = document.getElementById("endpoint-path");
const btnCopyNorm = document.getElementById("btn-copy-norm");
const summaryBox = document.getElementById("summary-box");
const tablaBody = document.getElementById("tabla-body");

let ultimoNormalizado = "";

const jsonEditor = createJsonEditorView({
  root: document.getElementById("json-viewer"),
  body: document.getElementById("editor-body"),
  meta: document.getElementById("json-meta"),
  buttonFormat: document.getElementById("btn-format"),
  buttonCollapse: document.getElementById("btn-collapse"),
  buttonCopy: document.getElementById("btn-json-copy"),
});

btnCopyNorm.addEventListener("click", () => {
  if (!ultimoNormalizado) return;
  navigator.clipboard.writeText(ultimoNormalizado);
  btnCopyNorm.textContent = "Copiado";
  setTimeout(() => (btnCopyNorm.textContent = "Copiar Normalizado"), 1400);
});

async function manejarConsulta(tipo, numero) {
  try {
    const payload = await consultarIdentidad(tipo, numero);
    const normalized = payload.normalized;
    const fields = normalized && normalized.fields ? normalized.fields : {};

    resultado.classList.remove("hidden");

    const esOk = payload.status >= 200 && payload.status < 300 && normalized !== null;
    httpBadge.textContent = `HTTP ${payload.status}`;
    httpBadge.className = `http-badge ${esOk ? "http-ok" : "http-err"}`;
    providerBadge.textContent = payload.provider || "proveedor";
    endpointPath.textContent = payload.endpoint || "/";

    renderSummary(summaryBox, fields);
    renderContractTable(tablaBody, fields, normalized ? normalized.mappings : {});

    ultimoNormalizado = normalized ? JSON.stringify(normalized, null, 2) : "";
    jsonEditor.setData(payload.raw !== undefined ? payload.raw : payload);
  } catch (error) {
    resultado.classList.remove("hidden");
    httpBadge.textContent = "ERROR";
    httpBadge.className = "http-badge http-err";
    providerBadge.textContent = "local";
    endpointPath.textContent = "/api/v1/identity/consultar";
    renderSummary(summaryBox, {});
    renderContractTable(tablaBody, {}, {});
    ultimoNormalizado = "";
    jsonEditor.setData({ error: String(error) });
  }
}

initSearchForm({
  form: document.getElementById("form"),
  input: document.getElementById("numero"),
  counter: document.getElementById("counter"),
  buttons: Array.from(document.querySelectorAll(".segmented button")),
  submitButton: document.getElementById("btn-submit"),
  onSearch: manejarConsulta,
});
