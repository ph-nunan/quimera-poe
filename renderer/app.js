// Quimera: liga as abas, a janela e os avisos que chegam do processo principal.
"use strict";

function setExpandido(v) {
  Q.expandido = v;
  $("#garra").classList.toggle("oculto", v);
  $("#painel").classList.toggle("oculto", !v);
  window.quimera.expandir(v);
  if (v && Q.abaAtual === "campanha") Campanha.desenhar(true);
}

function arrastavel(alvo, aoClicar) {
  let inicio = null;
  alvo.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (alvo.classList.contains("topo") && e.target.closest("button, .sync-mini, input, select")) return;
    inicio = { x: e.screenX, y: e.screenY, moveu: false };
    alvo.setPointerCapture(e.pointerId);
    alvo.classList.add("arrastando");
    window.quimera.arrastar("inicio");
    e.preventDefault();
  });
  alvo.addEventListener("pointermove", (e) => {
    if (inicio && Math.abs(e.screenX - inicio.x) + Math.abs(e.screenY - inicio.y) > 4) inicio.moveu = true;
  });
  const fim = (e) => {
    if (!inicio) return;
    const foiClique = !inicio.moveu && e.type === "pointerup";
    inicio = null;
    alvo.classList.remove("arrastando");
    window.quimera.arrastar("fim");
    if (foiClique && aoClicar) aoClicar();
  };
  alvo.addEventListener("pointerup", fim);
  alvo.addEventListener("lostpointercapture", fim);
  if (aoClicar) alvo.addEventListener("click", (e) => e.preventDefault());
}

async function iniciar() {
  // a mesma garra do botão grande vira o ícone pequeno do topo
  const mini = $("#garra svg").cloneNode(true);
  $("#recolher").append(mini);

  // arrastar: a garra e o topo do painel. Clique sem mexer = clique normal.
  arrastavel($("#garra"), () => setExpandido(true));
  arrastavel($(".topo"), null);
  $("#recolher").onclick = () => setExpandido(false);
  $("#fechar").onclick = () => window.quimera.esconder();
  $("#btn-ajustes").onclick = () => trocarAba(Q.abaAtual === "ajustes" ? "campanha" : "ajustes");
  $("#sync-mini").onclick = () => trocarAba("build");
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") window.quimera.esconder();
  });
  document.querySelectorAll(".aba").forEach((b) => (b.onclick = () => trocarAba(b.dataset.aba)));

  const e = await window.quimera.estadoInicial();
  Object.assign(Q.progresso, e.progresso || {});
  Q.area = e.area;
  Q.config = e.config;
  Q.sync = e.sync;
  Q.syncAnterior = e.syncAnterior;
  Q.referencia = e.referencia;
  Q.uso = e.uso;
  Q.modelos = e.modelos || {};
  Q.versao = e.versao;
  Q.syncStatus = e.syncRodando ? "carregando" : e.sync ? "ok" : "nunca";

  Campanha.iniciar();
  Build.iniciar();
  Rebuild.iniciar();
  Mercado.iniciar();
  AoVivo.iniciar();
  Ajustes.iniciar();

  Campanha.carregar(e.campanha);
  Build.desenhar();
  Rebuild.desenhar();
  desenharUso();
  $("#rodape").textContent = `v${e.versao} · dados em ${e.pastaDados}`;

  window.quimera.aoMudarArea((a) => {
    Q.area = a;
    mudou("area");
  });
  window.quimera.aoSync((d) => {
    Q.syncStatus = d.status;
    if (d.status === "ok") {
      Q.sync = d.resultado;
      Q.syncAnterior = d.anterior;
      Q.syncErro = null;
      if (d.motivo !== "automático") toast("Sync feito");
    } else if (d.status === "erro") {
      Q.syncErro = d.resultado && d.resultado.erro;
      if (d.motivo !== "automático") toast(`Sync falhou: ${Q.syncErro}`, "erro");
    }
    if (d.status === "carregando") return Build.desenharInfo();
    mudou("sync");
  });
  window.quimera.aoMostrar((s) => {
    if (s.area) Q.area = s.area;
    if (s.expandido !== Q.expandido) {
      Q.expandido = s.expandido;
      $("#garra").classList.toggle("oculto", s.expandido);
      $("#painel").classList.toggle("oculto", !s.expandido);
    }
    if (s.aba) trocarAba(s.aba);
    else if (Q.expandido && Q.abaAtual === "campanha") Campanha.desenhar(true);
    atualizarUso();
  });
}

iniciar();
