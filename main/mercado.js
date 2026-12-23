// Mercado: lê o item copiado do jogo, consulta o trade oficial e monta a compra por orçamento.
// Usa só a API pública do site de trade (a mesma do navegador). Respeita o limite de consultas.
const config = require("./config");
const motor = require("./motor");

const SITE = "https://www.pathofexile.com";
const UA = "Mozilla/5.0 (Quimera overlay)";
const ESPERA_MS = 2500; // espaço mínimo entre consultas ao trade

let ultimaConsulta = 0;
let bloqueadoAte = 0;
// O site informa os próprios limites em cada resposta (ex.: "5:10:60,15:60:120,30:300:1800" =
// 5 por 10 s, 15 por 60 s, 30 por 5 min). Guardamos o histórico por tipo de consulta e
// esperamos antes de chegar no limite, para nunca levar a pausa longa.
const limites = {}; // tipo → { regras: [[max, periodoSeg]], vezes: [ms] }

function tipoDaConsulta(url, corpo) {
  if (corpo) return "busca";
  if (url.includes("/fetch/")) return "detalhe";
  return "outro";
}

async function esperarVaga(tipo, aoEsperar) {
  const L = (limites[tipo] = limites[tipo] || { regras: [[5, 10], [15, 60], [30, 300]], vezes: [] });
  for (;;) {
    const agora = Date.now();
    let espera = 0;
    for (const [max, periodo] of L.regras) {
      const janela = L.vezes.filter((t) => agora - t < periodo * 1000);
      // margem de segurança: para em 2/3 do limite (o site conta também o trade aberto no navegador)
      if (janela.length >= Math.max(1, Math.floor((max * 2) / 3))) espera = Math.max(espera, janela[0] + periodo * 1000 - agora + 300);
    }
    if (espera <= 0) return;
    if (aoEsperar) aoEsperar(Math.ceil(espera / 1000));
    await new Promise((r) => setTimeout(r, Math.min(espera, 5000)));
  }
}

function lerLimites(tipo, r) {
  const L = limites[tipo];
  const regras = r.headers.get("x-rate-limit-ip");
  const estado = r.headers.get("x-rate-limit-ip-state");
  if (regras) L.regras = regras.split(",").map((x) => x.split(":").map(Number)).map(([m, p]) => [m, p]);
  if (estado) {
    // se o site contou mais consultas do que nós (outra aba do trade aberta), completa o histórico
    for (const [n, periodo] of estado.split(",").map((x) => x.split(":").map(Number))) {
      const nossas = L.vezes.filter((t) => Date.now() - t < periodo * 1000).length;
      for (let i = nossas; i < n; i++) L.vezes.push(Date.now());
    }
  }
  L.vezes = L.vezes.filter((t) => Date.now() - t < 3600 * 1000).sort((x, y) => x - y);
}

let avisoEspera = null; // a compra usa para mostrar "esperando o limite do trade"

async function pedir(url, corpo) {
  const agora = Date.now();
  if (agora < bloqueadoAte) {
    throw new Error(`O site de trade pediu uma pausa: tente em ${Math.ceil((bloqueadoAte - agora) / 1000)} s.`);
  }
  const tipo = tipoDaConsulta(url, corpo);
  await esperarVaga(tipo, avisoEspera);
  const falta = ultimaConsulta + ESPERA_MS - Date.now();
  if (falta > 0) await new Promise((r) => setTimeout(r, falta));
  ultimaConsulta = Date.now();
  limites[tipo].vezes.push(ultimaConsulta);
  const r = await fetch(url, {
    method: corpo ? "POST" : "GET",
    headers: { "User-Agent": UA, "Content-Type": "application/json" },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  lerLimites(tipo, r);
  if (r.status === 429) {
    const seg = Number(r.headers.get("retry-after") || 60);
    bloqueadoAte = Date.now() + seg * 1000;
    throw new Error(`Muitas consultas ao trade: o site pediu ${seg} s de pausa.`);
  }
  if (!r.ok) {
    let msg = "";
    try {
      const j = await r.json();
      msg = (j.error && j.error.message) || "";
    } catch {}
    throw new Error(`Trade respondeu ${r.status}${msg ? ": " + msg : "."}`);
  }
  return r.json();
}

function liga() {
  const c = config.ler();
  const sync = config.lerJson("sync-ultimo.json", null);
  return c.liga || (sync && sync.liga) || "Standard";
}

function urlLiga() {
  return encodeURIComponent(liga());
}

// ---------- tabela de stats do trade (texto → id) ----------
let matchers = null;

async function carregarStats() {
  if (matchers) return matchers;
  let dados = config.lerJson("trade-stats.json", null);
  const velho = !dados || Date.now() - (dados.quando || 0) > 3 * 24 * 3600 * 1000;
  if (velho) {
    try {
      const r = await pedir(`${SITE}/api/trade2/data/stats`);
      dados = { quando: Date.now(), result: r.result };
      config.gravarJson("trade-stats.json", dados);
    } catch (e) {
      if (!dados) throw e;
    }
  }
  matchers = [];
  for (const grupo of dados.result) {
    for (const e of grupo.entries) {
      if (!/^(explicit|implicit|rune|enchant|desecrated|fractured)\./.test(e.id)) continue;
      const partes = e.text.split("#").map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
      if (partes.length > 3) continue;
      const re = new RegExp("^" + partes.join("([+-]?\\d+(?:\\.\\d+)?)") + "$", "i");
      matchers.push({ id: e.id, tipo: e.id.split(".")[0], re, n: partes.length - 1 });
    }
  }
  return matchers;
}

// ---------- texto do item (Ctrl+C no jogo) ----------
function lerItem(texto) {
  const blocos = texto.replace(/\r/g, "").split(/\n-{4,}\n/);
  const topo = blocos[0].split("\n").map((s) => s.trim()).filter(Boolean);
  const item = { classe: null, raridade: null, nome: null, base: null, nivelItem: null, nivelReq: null, linhas: [] };
  for (const l of topo) {
    if (l.startsWith("Item Class:")) item.classe = l.slice(11).trim();
    else if (l.startsWith("Rarity:")) item.raridade = l.slice(7).trim();
  }
  const nomes = topo.filter((l) => !/^(Item Class|Rarity):/.test(l));
  if (nomes.length >= 2) [item.nome, item.base] = nomes;
  else item.base = nomes[0] || null;
  for (const b of blocos.slice(1)) {
    const ls = b.split("\n").map((s) => s.trim()).filter(Boolean);
    for (const l of ls) {
      let m;
      if ((m = /^Item Level:\s*(\d+)/.exec(l))) item.nivelItem = Number(m[1]);
      else if ((m = /^Level:\s*(\d+)/.exec(l))) item.nivelReq = item.nivelReq || Number(m[1]);
    }
    if (ls.some((l) => /^(Requirements|Item Level|Sockets|Quality|Evasion|Armour|Energy Shield|Physical Damage|Elemental Damage|Attacks per Second|Critical|Stack Size|Level:)/.test(l))) continue;
    item.linhas.push(...ls);
  }
  return item;
}

async function statsDoItem(item) {
  const ms = await carregarStats();
  const achados = [];
  for (const linhaBruta of item.linhas) {
    const sufixo = /\((implicit|rune|enchant|desecrated|fractured|crafted)\)$/.exec(linhaBruta);
    const tipo = sufixo ? (sufixo[1] === "crafted" ? "explicit" : sufixo[1]) : "explicit";
    const linha = linhaBruta.replace(/\s*\((implicit|rune|enchant|desecrated|fractured|crafted)\)$/, "");
    const m = ms.find((x) => x.tipo === tipo && x.re.test(linha));
    if (!m) continue;
    const nums = linha.match(m.re).slice(1).map(Number);
    const valor = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
    achados.push({ id: m.id, texto: linha, valor, tipo });
  }
  return achados;
}

// Busca que mostra SÓ aquele item: todas as linhas com o valor mínimo igual ao do item
function consultaExata(base, stats, nome) {
  const filtros = stats.filter((s) => s.tipo === "explicit" && s.valor != null).map((s) => ({ id: s.id, value: { min: s.valor } }));
  const q = { query: { status: { option: "securable" }, type: base, stats: [{ type: "and", filters: filtros }] }, sort: { price: "asc" } };
  if (nome && !filtros.length) q.query.name = nome;
  return q;
}

function linkDaConsulta(q) {
  return `${SITE}/trade2/search/poe2/${urlLiga()}?q=${encodeURIComponent(JSON.stringify(q))}`;
}

function linkExatoDoTrade(itemTrade) {
  const stats = [];
  for (const m of itemTrade.explicitMods || []) {
    if (typeof m !== "object" || !m.hash) continue;
    const n = (m.description || "").match(/-?\d+(?:\.\d+)?/g);
    if (!n) continue;
    const v = n.map(Number);
    stats.push({ id: m.hash.replace(/^stat\./, ""), valor: /Adds .* to /.test(m.description) && v.length >= 2 ? (v[0] + v[1]) / 2 : v[0], tipo: "explicit" });
  }
  return linkDaConsulta(consultaExata(itemTrade.typeLine, stats, itemTrade.name));
}

async function buscarEPegar(q, quantos = 10) {
  const s = await pedir(`${SITE}/api/trade2/search/poe2/${urlLiga()}`, q);
  const ids = (s.result || []).slice(0, quantos);
  let lista = [];
  for (let i = 0; i < ids.length; i += 10) {
    const r = await pedir(`${SITE}/api/trade2/fetch/${ids.slice(i, i + 10).join(",")}?query=${s.id}`);
    lista = lista.concat((r.result || []).filter(Boolean));
  }
  return { total: s.total || 0, id: s.id, lista };
}

function resumoListagem(r) {
  const p = (r.listing && r.listing.price) || {};
  return {
    nome: [r.item.name, r.item.typeLine].filter(Boolean).join(" "),
    icone: r.item.icon,
    preco: p.amount,
    moeda: p.currency,
    taxa: r.listing.fee || 0,
    vendedor: r.listing.account && r.listing.account.name,
    publicado: r.listing.indexed,
    mods: (r.item.explicitMods || []).map((m) => (typeof m === "string" ? m : m.description).replace(/\[([^\]|]+\|)?([^\]]+)\]/g, "$2")),
    link: linkExatoDoTrade(r.item),
    bruto: r,
  };
}

// ---------- Ctrl+D: quanto vale ----------
async function precificar(texto) {
  const item = lerItem(texto);
  if (!item.base) throw new Error("Não reconheci o texto copiado como um item do PoE.");
  const stats = await statsDoItem(item);
  const q = { query: { status: { option: "securable" } }, sort: { price: "asc" } };
  if (item.raridade === "Unique" && item.nome) {
    q.query.name = item.nome;
    q.query.type = item.base;
  } else if (item.raridade === "Rare" || item.raridade === "Magic") {
    q.query.type = item.base;
    q.query.filters = { type_filters: { filters: { rarity: { option: "nonunique" } } } };
    const usaveis = stats.filter((s) => s.tipo === "explicit" && s.valor != null).slice(0, 6);
    q.query.stats = [{ type: "and", filters: usaveis.map((s) => ({ id: s.id, value: { min: Math.floor(s.valor * 0.85) } })) }];
  } else {
    q.query.type = item.nome || item.base;
  }
  let r = await buscarEPegar(q, 10);
  let afrouxou = false;
  if (r.lista.length < 3 && q.query.stats) {
    // poucos resultados: procura com os 3 stats mais valiosos só
    q.query.stats[0].filters = q.query.stats[0].filters.slice(0, 3);
    r = await buscarEPegar(q, 10);
    afrouxou = true;
  }
  return { item, stats, total: r.total, afrouxou, linkBusca: linkDaConsulta(q), listagens: r.lista.map(resumoListagem).map(({ bruto, ...x }) => x) };
}

// ---------- Ctrl+F: vale para a minha build? ----------
const SLOT_POR_CLASSE = {
  "Body Armours": "Body Armour", Helmets: "Helmet", Gloves: "Gloves", Boots: "Boots", Belts: "Belt",
  Amulets: "Amulet", Rings: "Ring", Quivers: "Weapon 2", Shields: "Weapon 2", Foci: "Weapon 2",
  Bows: "Weapon 1", Crossbows: "Weapon 1", Wands: "Weapon 1", Staves: "Weapon 1", "Quarterstaves": "Weapon 1",
  Sceptres: "Weapon 1", "One Hand Maces": "Weapon 1", "Two Hand Maces": "Weapon 1", Spears: "Weapon 1",
  Charms: "Charm 1", "Life Flasks": "Flask 1", "Mana Flasks": "Flask 2",
};

async function avaliar(texto) {
  const item = lerItem(texto);
  const slot = SLOT_POR_CLASSE[item.classe];
  if (!slot) throw new Error(`Ainda não sei simular itens do tipo "${item.classe || "?"}".`);
  const sync = config.lerJson("sync-ultimo.json", null);
  if (!sync) throw new Error("Faça um Sync na aba Build primeiro: preciso do seu personagem no PoB.");
  const arq = motor.temporario("item-avaliar.txt", texto);
  const r = await motor.rodar(["simular", "--nome", sync.personagem, "--slot", slot, "--texto", arq]);
  if (!r.ok) throw new Error(r.erro);
  return { item, ...r };
}

// ---------- Compra por orçamento ----------
const SLOTS_COMPRA = [
  { slot: "Helmet", categoria: "armour.helmet", nome: "Elmo" },
  { slot: "Body Armour", categoria: "armour.chest", nome: "Peitoral" },
  { slot: "Gloves", categoria: "armour.gloves", nome: "Luvas" },
  { slot: "Boots", categoria: "armour.boots", nome: "Botas", extra: { id: "explicit.stat_2250533757", min: 10 } },
  { slot: "Belt", categoria: "accessory.belt", nome: "Cinto" },
  { slot: "Amulet", categoria: "accessory.amulet", nome: "Amuleto" },
  { slot: "Ring", categoria: "accessory.ring", nome: "Anel" },
];
// Busca anônima no trade não aceita grupo "com pesos" (dá "Query is too complex").
// Então cada espaço faz duas buscas simples, ordenadas por um stat, e o PoB decide.
const PS = {
  vida: "pseudo.pseudo_total_life",
  res: "pseudo.pseudo_total_elemental_resistance",
};
function buscasDoEspaco(s, sync, exaltados) {
  const filtros = {
    type_filters: { filters: { category: { option: s.categoria } } },
    req_filters: { filters: { lvl: { max: sync.nivel } } },
    trade_filters: { filters: { price: { max: exaltados, option: "exalted" } } },
  };
  const extra = s.extra ? [{ id: s.extra.id, value: { min: s.extra.min } }] : [];
  const q = (stats, ordem) => ({
    query: { status: { option: "securable" }, stats: [{ type: "and", filters: [...stats, ...extra] }], filters: filtros },
    sort: { [`stat.${ordem}`]: "desc" },
  });
  // uma busca só por espaço (o trade anônimo tem cota baixa): itens com resistência, os de mais vida primeiro
  return [q([{ id: PS.vida, value: { min: 20 } }, { id: PS.res, value: { min: 20 } }], PS.vida)];
}

async function comprar({ exaltados, gold }, progresso) {
  const sync = config.lerJson("sync-ultimo.json", null);
  if (!sync) throw new Error("Faça um Sync na aba Build primeiro.");
  const candidatos = [];
  let i = 0;
  avisoEspera = (seg) => progresso({ etapa: `Esperando o limite de consultas do trade (${seg} s)…` });
  for (const s of SLOTS_COMPRA) {
    i++;
    progresso({ etapa: `Procurando ${s.nome} (${i}/${SLOTS_COMPRA.length})`, pct: Math.round((100 * (i - 1)) / (SLOTS_COMPRA.length + 1)) });
    let achados = [];
    let parou = false;
    for (const q of buscasDoEspaco(s, sync, exaltados)) {
      try {
        const r = await buscarEPegar(q, 10);
        achados = achados.concat(r.lista);
      } catch (e) {
        progresso({ etapa: `${s.nome}: ${e.message}` });
        if (/pausa/.test(e.message)) parou = true;
        break;
      }
    }
    if (parou) break;
    const vistos = new Set();
    const r = { lista: achados.filter((x) => !vistos.has(x.id) && vistos.add(x.id)) };
    const lista = r.lista.filter((x) => (x.listing.fee || 0) <= gold);
    if (!lista.length) continue;
    const arq = motor.temporario("compra-lote.json", lista);
    const sim = await motor.rodar(["simular-lote", "--nome", sync.personagem, "--slot", s.slot, "--json", arq]);
    if (!sim.ok) throw new Error(sim.erro);
    for (const res of sim.resultados) {
      if (res.nota <= 5) continue;
      const bruto = lista[res.indice];
      const preco = bruto.listing.price || {};
      if (preco.currency !== "exalted") continue;
      candidatos.push({ grupo: s.slot === "Ring" ? res.slot : s.slot, nomeSlot: s.nome, ...res, ...resumoListagem(bruto), precoEx: preco.amount });
    }
  }
  avisoEspera = null;
  progresso({ etapa: "Escolhendo a melhor combinação para o seu dinheiro", pct: 90 });
  // guloso: melhor ganho por exaltado, um item por espaço, dentro do dinheiro e da taxa
  candidatos.sort((a, b) => b.nota / Math.max(1, b.precoEx) - a.nota / Math.max(1, a.precoEx));
  const escolhidos = [];
  let gastoEx = 0;
  let gastoGold = 0;
  const usados = new Set();
  for (const c of candidatos) {
    if (usados.has(c.grupo)) continue;
    if (gastoEx + c.precoEx > exaltados || gastoGold + c.taxa > gold) continue;
    escolhidos.push(c);
    usados.add(c.grupo);
    gastoEx += c.precoEx;
    gastoGold += c.taxa;
  }
  let combo = null;
  if (escolhidos.length > 1) {
    const arq = motor.temporario("compra-combo.json", escolhidos.map((c) => ({ slot: c.grupo, item: c.bruto.item })));
    const r = await motor.rodar(["combo", "--nome", sync.personagem, "--json", arq]);
    if (r.ok) combo = r;
  }
  progresso({ etapa: "Pronto", pct: 100 });
  return {
    gastoEx, gastoGold, combo,
    itens: escolhidos.map(({ bruto, ...c }) => c),
    alternativas: candidatos.filter((c) => !escolhidos.includes(c)).slice(0, 6).map(({ bruto, ...c }) => c),
  };
}

module.exports = { lerItem, precificar, avaliar, comprar, liga };
