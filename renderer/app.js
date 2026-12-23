// Quimera: tela. Campanha (checklist por ato), com "você está aqui" vindo do log do jogo.
"use strict";

const $ = (s) => document.querySelector(s);
const TAGS = {
  obrigatorio: ["OBRIGATÓRIO", "t-obrigatorio"],
  buff: ["BUFF PERMANENTE", "t-buff"],
  equipar: ["EQUIPAR", "t-equipar"],
  chefe: ["CHEFE", "t-chefe"],
  ascendencia: ["ASCENDÊNCIA", "t-ascendencia"],
  pular: ["PODE PULAR", "t-pular"],
};

let campanha = null; // dados da campanha (JSON)
let progresso = { feitos: {}, atoAberto: null, mostrarPulaveis: true, mostrarFeitos: true, abertos: {} };
let area = null; // { areaId, nivelArea }
let expandido = false;

// ---------- utilidades ----------
function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto != null) e.textContent = texto;
  return e;
}

function todosPassos(lista, saida = []) {
  for (const p of lista || []) {
    saida.push(p);
    todosPassos(p.sub, saida);
  }
  return saida;
}

let salvarTimer = null;
function salvar() {
  clearTimeout(salvarTimer);
  salvarTimer = setTimeout(() => window.quimera.salvarProgresso(progresso), 250);
}

// Em que ato e passo a área atual cai?
function localizar(areaId) {
  if (!campanha || !areaId) return null;
  for (const ato of campanha.atos) {
    const p = todosPassos(ato.passos).find((x) => x.areaId && x.areaId === areaId);
    if (p) return { ato, passo: p };
  }
  // cidade ou área sem passo próprio: deduz o ato pelo número (G3_town → ato 3)
  const m = /^G(\d+)_/.exec(areaId);
  if (m) {
    const ato = campanha.atos.find((a) => a.id === "ato" + m[1]);
    if (ato) return { ato, passo: null };
  }
  return null;
}

function nomeArea(areaId) {
  const loc = localizar(areaId);
  if (loc && loc.passo) return loc.passo.zona;
  if (/_town$/.test(areaId)) return "cidade";
  if (/^Hideout/.test(areaId)) return "seu hideout";
  return areaId;
}

// ---------- desenho ----------
function desenharAqui() {
  const box = $("#aqui");
  box.innerHTML = "";
  if (!area) {
    box.append("Ainda não li nenhuma área no log do jogo. Entre numa área e ela aparece aqui.");
    return;
  }
  const loc = localizar(area.areaId);
  box.append("📍 Você está em ");
  box.append(el("b", null, nomeArea(area.areaId)));
  if (loc) box.append(` · ${loc.ato.nome}`);
  box.append(` · área nível ${area.nivelArea}`);
  if (loc && loc.passo) {
    const b = el("button", "pular-para", "ir para o passo");
    b.onclick = () => {
      abrirAto(loc.ato.id);
      rolarParaAtual();
    };
    box.append(b);
  }
}

function desenharAtos() {
  const box = $("#atos");
  box.innerHTML = "";
  const atual = area && localizar(area.areaId);
  for (const ato of campanha.atos) {
    const lista = todosPassos(ato.passos);
    const feitos = lista.filter((p) => progresso.feitos[p.id]).length;
    const b = el("button", "ato-btn");
    b.textContent = ato.nome;
    if (ato.id === progresso.atoAberto) b.classList.add("ativo");
    if (atual && atual.ato.id === ato.id) b.classList.add("atual");
    const barra = el("span", "barra");
    barra.style.width = (lista.length ? (100 * feitos) / lista.length : 0) + "%";
    b.append(barra);
    b.title = `${feitos} de ${lista.length} feitos`;
    b.onclick = () => abrirAto(ato.id);
    box.append(b);
  }
}

function desenharResumo(ato) {
  const box = $("#resumo-ato");
  box.innerHTML = "";
  const partes = [];
  if (ato.niveis) partes.push(["Níveis ", ato.niveis]);
  if (ato.penalidadeRes != null) partes.push(["Penalidade de resistência: ", `${ato.penalidadeRes}%`]);
  if (ato.penalidadeResAoSair != null) partes.push(["depois do chefe: ", `${ato.penalidadeResAoSair}%`]);
  if (ato.chefeFinal) partes.push(["Chefe final: ", `${ato.chefeFinal.nome}${ato.chefeFinal.dano?.length ? " (" + ato.chefeFinal.dano.join(", ") + ")" : ""}`]);
  partes.forEach(([rot, val], i) => {
    if (i) box.append(" · ");
    box.append(rot);
    box.append(el("b", null, val));
  });
}

function visivelPorFiltro(p) {
  const tags = p.tags || [];
  if (!progresso.mostrarPulaveis && tags.includes("pular") && !tags.includes("obrigatorio") && !tags.includes("buff")) return false;
  if (!progresso.mostrarFeitos && progresso.feitos[p.id] && !(p.sub && p.sub.length)) return false;
  return true;
}

function desenharPasso(p, numero) {
  const li = el("li", "passo");
  li.dataset.id = p.id;
  const tags = p.tags || [];
  if (tags.includes("pular")) li.classList.add("e-pular");
  if (progresso.feitos[p.id]) li.classList.add("feito");
  const ehAqui = area && p.areaId && p.areaId === area.areaId;
  if (ehAqui) li.classList.add("atual");

  const linha = el("div", "linha");
  const cb = el("input");
  cb.type = "checkbox";
  cb.checked = !!progresso.feitos[p.id];
  cb.title = "Marcar como feito";
  cb.onchange = () => {
    if (cb.checked) progresso.feitos[p.id] = Date.now();
    else delete progresso.feitos[p.id];
    salvar();
    desenharTudo(false);
  };
  linha.append(cb);

  const corpo = el("div", "corpo");
  const cab = el("div", "cab");
  if (numero) cab.append(el("span", "num", numero));
  cab.append(el("span", "zona", p.zona));
  if (ehAqui) cab.append(el("span", "marcador-aqui", "VOCÊ ESTÁ AQUI"));
  for (const t of tags) if (TAGS[t]) cab.append(el("span", "tag " + TAGS[t][1], TAGS[t][0]));
  if (p.confianca === "baixa" || p.confianca === "media") {
    const t = el("span", "tag t-baixa", p.confianca === "baixa" ? "⚠ CONFIRMAR" : "? CONFERIR");
    t.title = p.confianca === "baixa"
      ? "Não consegui confirmar este passo para o 1.0"
      : "As fontes divergem ou só uma confirma este passo";
    cab.append(t);
  }
  corpo.append(cab);
  if (p.titulo) corpo.append(el("div", "titulo", p.titulo));
  if (p.detalhe) corpo.append(el("div", "detalhe", p.detalhe));
  if (p.recompensa) corpo.append(el("div", "recompensa", p.recompensa));

  if (p.sub && p.sub.length) {
    const aberto = progresso.abertos[p.id] !== false; // aberto por padrão
    const bt = el("button", "expandir", aberto ? `▾ dentro desta área (${p.sub.length})` : `▸ dentro desta área (${p.sub.length})`);
    bt.onclick = () => {
      progresso.abertos[p.id] = !aberto;
      salvar();
      desenharTudo(false);
    };
    corpo.append(bt);
    if (aberto) {
      const ol = el("ol");
      p.sub.filter(visivelPorFiltro).forEach((s) => ol.append(desenharPasso(s, null)));
      corpo.append(ol);
    }
  }
  linha.append(corpo);
  li.append(linha);
  return li;
}

function desenharPassos() {
  const ato = campanha.atos.find((a) => a.id === progresso.atoAberto) || campanha.atos[0];
  progresso.atoAberto = ato.id;
  desenharResumo(ato);
  const ol = $("#passos");
  ol.innerHTML = "";
  let n = 0;
  for (const p of ato.passos) {
    n++;
    if (!visivelPorFiltro(p)) continue;
    ol.append(desenharPasso(p, n + "."));
  }
}

function desenharRodape(estado) {
  const fontes = (campanha && campanha.fontes) || [];
  $("#rodape").textContent =
    `Progresso salvo em ${estado.arquivoProgresso}` +
    (campanha ? ` · dados ${campanha.versao}, ${campanha.geradoEm || ""}` : "") +
    (fontes.length ? ` · fontes: ${fontes.map((f) => f.nome).join(", ")}` : "");
}

function desenharTudo(rolar) {
  if (!campanha) return;
  desenharAqui();
  desenharAtos();
  desenharPassos();
  if (rolar) rolarParaAtual();
}

function rolarParaAtual() {
  requestAnimationFrame(() => {
    const atual = document.querySelector(".passo.atual");
    if (atual) atual.scrollIntoView({ block: "center", behavior: "smooth" });
  });
}

function abrirAto(id) {
  progresso.atoAberto = id;
  salvar();
  desenharTudo(false);
  $("#aba-campanha").scrollTop = 0;
}

function semCampanha(info) {
  const box = $("#passos");
  box.innerHTML = "";
  const a = el("div", "aviso");
  a.append(`Ainda não tenho os dados da campanha (${info.erro}).`);
  a.append(el("br"));
  a.append(`Arquivo esperado: ${info.arquivo}`);
  a.append(el("br"));
  const b = el("button", null, "Tentar de novo");
  b.onclick = async () => iniciarCampanha(await window.quimera.recarregarCampanha());
  a.append(b);
  box.append(a);
}

function iniciarCampanha(info) {
  if (!info.ok) return semCampanha(info);
  campanha = info.dados;
  // as provas de ascendência viram uma aba própria, ao lado dos atos
  if (Array.isArray(campanha.ascendencia) && !campanha.atos.some((a) => a.id === "asc")) {
    campanha.atos.push({
      id: "asc",
      nome: "Ascendência",
      passos: campanha.ascendencia.map((t) => ({
        id: "asc-" + t.ordem,
        zona: t.nome,
        areaId: t.areaId,
        titulo: `${t.ordem}ª ascendência`,
        detalhe: t.onde,
        tags: ["ascendencia"],
        confianca: t.confianca,
      })),
    });
  }
  // abre no ato onde o jogador está, se não houver um escolhido
  const loc = area && localizar(area.areaId);
  if (!progresso.atoAberto && loc) progresso.atoAberto = loc.ato.id;
  desenharTudo(true);
}

// ---------- abas e janela ----------
function trocarAba(nome) {
  document.querySelectorAll(".aba").forEach((b) => b.classList.toggle("ativa", b.dataset.aba === nome));
  document.querySelectorAll(".conteudo").forEach((s) => s.classList.toggle("oculto", s.id !== "aba-" + nome));
}

function setExpandido(v) {
  expandido = v;
  $("#garra").classList.toggle("oculto", v);
  $("#painel").classList.toggle("oculto", !v);
  window.quimera.expandir(v);
  if (v) desenharTudo(true);
}

async function iniciar() {
  // a mesma garra do botão grande vira o ícone pequeno do topo
  $("#recolher").append($("#garra svg").cloneNode(true));

  $("#garra").onclick = () => setExpandido(true);
  $("#recolher").onclick = () => setExpandido(false);
  $("#fechar").onclick = () => window.quimera.esconder();
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") window.quimera.esconder();
  });
  document.querySelectorAll(".aba").forEach((b) => (b.onclick = () => trocarAba(b.dataset.aba)));

  const estado = await window.quimera.estadoInicial();
  progresso = Object.assign(progresso, estado.progresso || {});
  area = estado.area;
  $("#f-pular").checked = progresso.mostrarPulaveis !== false;
  $("#f-feitos").checked = progresso.mostrarFeitos !== false;
  $("#f-pular").onchange = (e) => { progresso.mostrarPulaveis = e.target.checked; salvar(); desenharTudo(false); };
  $("#f-feitos").onchange = (e) => { progresso.mostrarFeitos = e.target.checked; salvar(); desenharTudo(false); };

  iniciarCampanha(estado.campanha);
  desenharRodape(estado);

  window.quimera.aoMudarArea((a) => {
    area = a;
    const loc = localizar(a.areaId);
    if (loc) progresso.atoAberto = loc.ato.id; // segue você de ato em ato
    desenharTudo(true);
  });
  window.quimera.aoMostrar((s) => {
    if (s.area) area = s.area;
    if (expandido) desenharTudo(true);
  });
}

iniciar();
