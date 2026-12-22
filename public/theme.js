// Aplica o tema antes da primeira pintura. Arquivo separado porque a política de segurança bloqueia scripts na página.
(function () {
  var escuro = matchMedia("(prefers-color-scheme: dark)");
  function aplicar() {
    var tema;
    try {
      tema = JSON.parse(localStorage.getItem("dietcoach.settings") || "{}").theme;
    } catch (e) {
      /* configuração ilegível: segue o aparelho */
    }
    var dark = tema === "escuro" || (tema !== "claro" && escuro.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? "#1c1917" : "#0f766e";
  }
  aplicar();
  escuro.addEventListener("change", aplicar);
  addEventListener("dietcoach:tema", aplicar);
})();
