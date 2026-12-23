// Quimera: peças comuns a todas as abas (estado, utilidades, abas, alertas, medidor de IA).
"use strict";

const $ = (s) => document.querySelector(s);

// Estado compartilhado. Cada aba lê daqui e se redesenha quando algo muda.
const Q = {
  campanha: null,
  progresso: { feitos: {}, atoAberto: null, mostrarPulaveis: true, mostrarFeitos: true, abertos: {} },
  area: null, // { areaId, nivelArea }
  sync: null, // último Sync com o PoB
  syncAnterior: null,
  syncStatus: "nunca", // nunca | carregando | ok | erro
  syncErro: null,
  referencia: null, // build de referência importada
  config: null,
  modelos: {},
  uso: null,
  abaAtual: "campanha",
  expandido: false,
  alertas: {}, // aba → [textos]
  ouvintes: [],
};

// Qualquer aba pode pedir "redesenhe quando o estado mudar"
function aoMudar(fn) {
  Q.ouvintes.push(fn);
}
function mudou(oque) {
  for (const fn of Q.ouvintes) {
    try {
      fn(oque);
    } catch (e) {
      console.error(e);
    }
  }
}

function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto != null) e.textContent = texto;
  return e;
}

function num(v, casas = 0) {
  if (v == null || Number.isNaN(v)) return "–";
  return Number(v).toLocaleString("pt-BR", { maximumFractionDigits: casas, minimumFractionDigits: 0 });
}

function sinal(v, casas = 0) {
  if (!v) return "";
  return (v > 0 ? "+" : "") + num(v, casas);
}

function haQuanto(seg) {
  if (!seg) return "nunca";
  const d = Math.round(Date.now() / 1000 - seg);
  if (d < 60) return "agora há pouco";
  if (d < 3600) return `há ${Math.round(d / 60)} min`;
  if (d < 86400) return `há ${Math.round(d / 3600)} h`;
  return `há ${Math.round(d / 86400)} dias`;
}

function todosPassos(lista, saida = []) {
  for (const p of lista || []) {
    saida.push(p);
    todosPassos(p.sub, saida);
  }
  return saida;
}

let salvarTimer = null;
function salvarProgresso() {
  clearTimeout(salvarTimer);
  salvarTimer = setTimeout(() => window.quimera.salvarProgresso(Q.progresso), 250);
}

function toast(texto, tipo = "ok") {
  const t = $("#toast");
  t.textContent = texto;
  t.className = "toast " + tipo;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add("oculto"), 4500);
}

// ---------- abas ----------
function trocarAba(nome) {
  Q.abaAtual = nome;
  document.querySelectorAll(".aba").forEach((b) => b.classList.toggle("ativa", b.dataset.aba === nome));
  $("#btn-ajustes").classList.toggle("ativo", nome === "ajustes");
  document.querySelectorAll(".conteudo").forEach((s) => s.classList.toggle("oculto", s.id !== "aba-" + nome));
  mudou("aba");
}

// ---------- alertas (bolinha vermelha na aba) ----------
function definirAlertas(aba, lista) {
  Q.alertas[aba] = lista || [];
  const b = document.querySelector(`.aba[data-aba="${aba}"] .ponto`);
  if (b) {
    b.classList.toggle("oculto", !Q.alertas[aba].length);
    b.parentElement.title = b.parentElement.title.split("\n⚠")[0] + (Q.alertas[aba].length ? "\n⚠ " + Q.alertas[aba].join("\n⚠ ") : "");
  }
  const algum = Object.values(Q.alertas).some((l) => l.length);
  $("#garra-alerta").classList.toggle("oculto", !algum);
}

// ---------- link: só abre no navegador ----------
function botaoLink(texto, url, classe = "botao") {
  const b = el("button", classe, texto);
  b.onclick = async () => {
    const ok = await window.quimera.abrirLink(url);
    if (!ok) toast("Esse link não é de um site conhecido; não abri.", "erro");
  };
  return b;
}

// ---------- medidor de uso de IA (anel no canto) ----------
function desenharUso() {
  const u = Q.uso;
  const arco = $("#uso-arco");
  const C = 2 * Math.PI * 15;
  const pct = u ? u.pct : 0;
  arco.style.strokeDasharray = `${(C * pct) / 100} ${C}`;
  arco.classList.toggle("alto", pct >= 80);
  const dica = $("#uso-dica");
  dica.innerHTML = "";
  if (!u) return;
  dica.append(el("b", null, "Uso de IA nesta semana"));
  const nomeProv = { "claude-code": "Claude (seu plano, via Claude Code)", anthropic: "Claude (chave de API)", openai: "GPT (chave de API)" }[u.provedor] || u.provedor;
  const linhas = [
    ["Motor", nomeProv],
    ["Modelo", u.modelo || "–"],
    ["Chamadas do Quimera", num(u.chamadas)],
    ["Gasto do Quimera", u.semCusto && !u.usd ? "sem custo informado" : `US$ ${num(u.usd, 3)}`],
    ["Limite que você definiu", u.limiteUSD ? `US$ ${num(u.limiteUSD, 2)} (${num(pct)}%)` : "sem limite"],
  ];
  for (const [a, b] of linhas) {
    const l = el("div", "uso-linha");
    l.append(el("span", null, a), el("span", null, b));
    dica.append(l);
  }
  dica.append(el("div", "apagado", "Conta só o que o Quimera usou. O uso total do seu plano fica no site do provedor."));
}

async function atualizarUso() {
  Q.uso = await window.quimera.uso();
  desenharUso();
}

// ---------- sync no topo ----------
function desenharSyncMini() {
  const s = $("#sync-mini");
  s.className = "sync-mini " + Q.syncStatus;
  const quando = Q.sync ? haQuanto(Q.sync.quando) : "nunca";
  s.textContent = Q.syncStatus === "carregando" ? "⟳ Sync…" : `Sync ${quando}`;
  s.title = Q.syncStatus === "erro" ? `Último Sync falhou: ${Q.syncErro}` : "Sync com o PoB (automático a cada 10 min)";
}

// Texto da IA (títulos "## ", tópicos "- ", **negrito**, links) → HTML seguro, sem innerHTML
function textoIA(t) {
  const box = el("div", "ia-texto");
  let lista = null;
  const linha = (alvo, txt) => {
    const partes = String(txt).split(/(\*\*[^*]+\*\*|https?:\/\/[^\s)\]]+)/g);
    for (const p of partes) {
      if (!p) continue;
      if (/^\*\*[^*]+\*\*$/.test(p)) alvo.append(el("b", null, p.slice(2, -2)));
      else if (/^https?:\/\//.test(p)) {
        const a = el("a", null, p.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60));
        a.href = "#";
        a.title = p;
        a.onclick = (e) => {
          e.preventDefault();
          window.quimera.abrirLink(p).then((ok) => !ok && toast("Por segurança só abro sites conhecidos. Copie o link: " + p, "erro"));
        };
        alvo.append(a);
      } else alvo.append(document.createTextNode(p));
    }
  };
  for (const bruto of String(t || "").split("\n")) {
    const l = bruto.trim();
    if (!l) {
      lista = null;
      continue;
    }
    const h = /^#{1,4}\s+(.*)$/.exec(l);
    const li = /^([-*•]|\d+\.)\s+(.*)$/.exec(l);
    if (h) {
      lista = null;
      box.append(el("h4", null, h[1].replace(/\*\*/g, "")));
    } else if (li) {
      if (!lista) box.append((lista = el("ul")));
      const item = el("li");
      linha(item, li[2]);
      lista.append(item);
    } else {
      lista = null;
      const p = el("p");
      linha(p, l);
      box.append(p);
    }
  }
  return box;
}
