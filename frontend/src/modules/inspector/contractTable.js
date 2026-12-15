export function renderContractTable(tbody, fields, mappings) {
  tbody.replaceChildren();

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
