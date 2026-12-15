export function initSearchForm({ form, input, counter, buttons, submitButton, onSearch }) {
  let modoActual = "auto";

  function actualizarContador() {
    const len = input.value.length;
    const target = modoActual === "ruc" ? 11 : modoActual === "dni" ? 8 : len > 8 ? 11 : 8;
    counter.textContent = `${len}/${target}`;
  }

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      buttons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      modoActual = btn.dataset.mode;
      actualizarContador();
      input.focus();
    });
  });

  input.addEventListener("input", () => {
    input.value = input.value.replace(/\D/g, "");
    actualizarContador();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const numero = input.value.trim();
    if (!numero) return;
    const tipo = modoActual === "auto" ? (numero.length === 11 ? "ruc" : "dni") : modoActual;

    submitButton.disabled = true;
    submitButton.textContent = "Consultando...";
    try {
      await onSearch(tipo, numero);
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = "Consultar";
    }
  });

  actualizarContador();
}
