import { copyText } from "../../services/clipboard.js";

const LIMITE_VISUAL = 160;

export function renderContractTable(tbody, fields, mappings) {
  tbody.replaceChildren();

  for (const [k, v] of Object.entries(fields)) {
    const esNull = v === null || v === undefined;
    const rawStr = esNull ? "" : typeof v === "string" ? v : JSON.stringify(v);
    const origen = mappings ? mappings[k] : null;

    const tr = document.createElement("tr");

    const tdKey = document.createElement("td");
    tdKey.className = "key-cell";
    tdKey.textContent = k;

    const tdVal = document.createElement("td");
    tdVal.className = esNull ? "val-cell val-null" : "val-cell";
    if (esNull) {
      tdVal.textContent = "null";
    } else {
      const valorSpan = document.createElement("span");
      let expandido = false;
      let expandBtn = null;

      const pintarValor = () => {
        if (rawStr.length > LIMITE_VISUAL && !expandido) {
          valorSpan.textContent = rawStr.slice(0, LIMITE_VISUAL) + "…";
        } else {
          valorSpan.textContent = rawStr;
        }
      };
      pintarValor();
      tdVal.appendChild(valorSpan);

      if (rawStr.length > LIMITE_VISUAL) {
        expandBtn = document.createElement("button");
        expandBtn.type = "button";
        expandBtn.className = "expand-btn";
        expandBtn.textContent = "Ver más";
        expandBtn.setAttribute("aria-expanded", "false");
        expandBtn.addEventListener("click", () => {
          expandido = !expandido;
          pintarValor();
          expandBtn.textContent = expandido ? "Ver menos" : "Ver más";
          expandBtn.setAttribute("aria-expanded", String(expandido));
        });
        tdVal.appendChild(expandBtn);
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "copy-mini";
      btn.textContent = "copiar";
      let timer = null;
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        btn.textContent = "Copiando...";
        try {
          await copyText(rawStr);
          btn.textContent = "Copiado";
          btn.classList.remove("error");
        } catch (_) {
          btn.textContent = "No se pudo copiar";
          btn.classList.add("error");
        } finally {
          btn.disabled = false;
          clearTimeout(timer);
          timer = setTimeout(() => {
            btn.textContent = "copiar";
            btn.classList.remove("error");
          }, 1600);
        }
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
