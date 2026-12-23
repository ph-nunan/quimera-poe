// Mercado: lê o item copiado do jogo, consulta o trade oficial e monta a compra por orçamento.
// Usa só a API pública do site de trade (a mesma do navegador). Respeita o limite de consultas.
const { net, app } = require("electron");
const config = require("./config");
const motor = require("./motor");

const SITE = "https://www.pathofexile.com";
// Igual ao Exiled Exchange: os pedidos saem pela rede do Chromium (net.fetch), com a identificação
// padrão do navegador e os cookies da sessão. O fetch do Node é barrado pelo Cloudflare do site, e
// com a sua conta logada (Ajustes → Entrar no site da GGG) o trade libera mais consultas e buscas maiores.
const UA = () => app.userAgentFallback;

function rede(url, opcoes = {}) {
  return net.fetch(url, { ...opcoes, credentials: "include", headers: { "User-Agent": UA(), ...(opcoes.headers || {}) } });
}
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
  // logado, o site usa o limite da CONTA (maior); anônimo, o do IP
  const regras = r.headers.get("x-rate-limit-account") || r.headers.get("x-rate-limit-ip");
  const estado = r.headers.get("x-rate-limit-account-state") || r.headers.get("x-rate-limit-ip-state");
  if (regras) L.regras = regras.split(",").map((x) => x.split(":").map(Number)).map(([m, p]) => [m, p]);
  if (estado) {
    for (const [n, periodo] of estado.split(",").map((x) => x.split(":").map(Number))) {
      const agora = Date.now();
      const nossas = L.vezes.filter((t) => agora - t < periodo * 1000).length;
      // consultas que o site contou e nós não (ex.: o trade aberto no navegador). A idade delas é
      // desconhecida: espalha pela janela em vez de marcar como "agora" (marcar como agora fazia
      // o Quimera esperar a janela INTEIRA — era o preço do Ctrl+D que nunca chegava).
      const faltam = n - nossas;
      for (let i = 1; i <= faltam; i++) L.vezes.push(agora - (periodo * 1000 * i) / (faltam + 1));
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
  const r = await rede(url, {
    method: corpo ? "POST" : "GET",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  lerLimites(tipo, r);
  if (r.status === 429) {
    const seg = Number(r.headers.get("retry-after") || 60);
    bloqueadoAte = Date.now() + seg * 1000;
    throw new Error(`Muitas consultas ao trade: o site pediu ${seg} s de pausa.`);
  }
  if (r.status === 403) throw new Error("O site de trade recusou (403). Abra ⚙ Ajustes → Entrar no site da GGG uma vez, e tente de novo.");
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

// ---------- cotações (poe.ninja): quanto cada moeda vale em exaltados ----------
async function cotacoes() {
  const lg = liga();
  let c = config.lerJson("cotacoes.json", null);
  if (c && c.liga === lg && Date.now() - c.quando < 3600 * 1000) return c;
  try {
    const r = await rede(`https://poe.ninja/poe2/api/economy/exchange/current/overview?league=${encodeURIComponent(lg)}&type=Currency`);
    if (!r.ok) throw new Error(`poe.ninja respondeu ${r.status}`);
    const d = await r.json();
    const nomes = Object.fromEntries((d.items || []).map((i) => [i.id, i.name]));
    const ex = (d.lines.find((l) => l.id === "exalted") || {}).primaryValue;
    if (!ex) throw new Error("poe.ninja sem cotação do exaltado");
    const lista = d.lines
      .filter((l) => l.primaryValue > 0 && nomes[l.id])
      .map((l) => ({ id: l.id, nome: nomes[l.id], ex: l.primaryValue / ex }))
      .sort((a, b) => b.ex - a.ex);
    c = { liga: lg, quando: Date.now(), lista };
    config.gravarJson("cotacoes.json", c);
    return c;
  } catch (e) {
    if (c) return { ...c, velho: true };
    // sem internet no poe.ninja: só o básico, para não travar
    return { liga: lg, quando: 0, velho: true, lista: [{ id: "divine", nome: "Divine Orb", ex: 100 }, { id: "exalted", nome: "Exalted Orb", ex: 1 }, { id: "chaos", nome: "Chaos Orb", ex: 6 }] };
  }
}

function emExaltados(cot, qtd, moeda) {
  const m = cot.lista.find((x) => x.id === moeda);
  return m ? qtd * m.ex : null;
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
  { slot: "Weapon 1", categoria: "weapon.bow", nome: "Arco", guia: true },
  { slot: "Weapon 2", categoria: "armour.quiver", nome: "Aljava", guia: true },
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
async function buscasDoEspaco(s, sync, exaltados, comConta) {
  const filtros = {
    type_filters: { filters: { category: { option: s.categoria } } },
    req_filters: { filters: { lvl: { max: sync.nivel } } },
    // sem "option" = "Exalted Orb Equivalent": o site converte qualquer moeda para exaltado
    trade_filters: { filters: { price: { max: Math.floor(exaltados) } } },
  };
  const extra = s.extra ? [{ id: s.extra.id, value: { min: s.extra.min } }] : [];
  // arma (arco/aljava): não carrega resistência — os mods do guia decidem, do mais barato
  // para o mais caro, e o PoB escolhe. É onde o dinheiro mais rende quando o cap está justo.
  if (s.guia) {
    const stats = await statsDeTextos(s.mods || []);
    const fs = stats.map((x) => ({ id: x.id, value: x.valor != null ? { min: Math.floor(x.valor * 0.7) } : {} }));
    if (!fs.length) return [];
    const grupo = comConta && fs.length > 2
      ? [{ type: "count", value: { min: Math.max(1, Math.ceil(fs.length * 0.6)) }, filters: fs }]
      : [{ type: "and", filters: fs.slice(0, 2) }];
    return [{ query: { status: { option: "securable" }, stats: grupo, filters: filtros }, sort: { price: "asc" } }];
  }
  const q = (stats, ordem) => ({
    query: { status: { option: "securable" }, stats: [{ type: "and", filters: [...stats, ...extra] }], filters: filtros },
    sort: { [`stat.${ordem}`]: "desc" },
  });
  // o que o item atual dá de resistência, POR TIPO: o candidato precisa repor (senão o PoB veta tudo)
  const repor = resistenciasDoSlot(sync, s.slot);
  const filtrosRes = Object.entries(repor).filter(([, v]) => v >= 10)
    .map(([t, v]) => ({ id: `pseudo.pseudo_total_${t}_resistance`, value: { min: Math.floor(v * 0.8) } }));
  const base = [q([{ id: PS.vida, value: { min: 20 } }, ...(filtrosRes.length ? filtrosRes : [{ id: PS.res, value: { min: 20 } }])], PS.vida)];
  // logado no site, a cota é maior: uma segunda busca com os de mais resistência primeiro
  if (comConta) base.push(q(filtrosRes.length ? filtrosRes : [{ id: PS.res, value: { min: 30 } }], PS.res));
  return base;
}

async function comprar({ carteira, gold }, progresso) {
  const sync = config.lerJson("sync-ultimo.json", null);
  if (!sync) throw new Error("Faça um Sync na aba Build primeiro.");
  const cot = await cotacoes();
  const exaltados = (carteira || []).reduce((t, m) => t + (emExaltados(cot, Number(m.qtd) || 0, m.id) || 0), 0);
  if (!(exaltados >= 1)) throw new Error("Sua carteira vale menos de 1 exaltado. Coloque as moedas que quer gastar.");
  const ref = config.lerJson("referencia.json", null);
  const fase = ref && (ref.fases || []).find((f) => (f.nivelMin || 0) <= sync.nivel && sync.nivel <= (f.nivelMax || 100));
  for (const s of SLOTS_COMPRA) {
    if (!s.guia) continue;
    const it = fase && (fase.itens || []).find((x) => x.slot === s.slot);
    s.mods = it ? it.mods || [] : [];
  }
  const candidatos = [];
  const diag = { achados: 0, caroTaxa: 0, simulados: 0, piores: 0, soCombinando: 0, moedaDesconhecida: 0, erros: [] };
  let i = 0;
  const comConta = await logado();
  avisoEspera = (seg) => progresso({ etapa: `Esperando o limite de consultas do trade (${seg} s)…` });
  for (const s of SLOTS_COMPRA) {
    i++;
    progresso({ etapa: `Procurando ${s.nome} (${i}/${SLOTS_COMPRA.length}) até ${Math.floor(exaltados)} ex`, pct: Math.round((100 * (i - 1)) / (SLOTS_COMPRA.length + 1)) });
    let achados = [];
    let parou = false;
    for (const q of await buscasDoEspaco(s, sync, exaltados, comConta)) {
      try {
        const r = await buscarEPegar(q, 10);
        achados = achados.concat(r.lista);
      } catch (e) {
        diag.erros.push(`${s.nome}: ${e.message}`);
        progresso({ etapa: `${s.nome}: ${e.message}` });
        if (/pausa/.test(e.message)) parou = true;
        break;
      }
    }
    if (parou) break;
    const vistos = new Set();
    achados = achados.filter((x) => !vistos.has(x.id) && vistos.add(x.id));
    diag.achados += achados.length;
    const lista = achados.filter((x) => (x.listing.fee || 0) <= gold);
    diag.caroTaxa += achados.length - lista.length;
    if (!lista.length) continue;
    const arq = motor.temporario("compra-lote.json", lista);
    const sim = await motor.rodar(["simular-lote", "--nome", sync.personagem, "--slot", s.slot, "--json", arq]);
    if (!sim.ok) throw new Error(sim.erro);
    for (const res of sim.resultados) {
      diag.simulados++;
      if (res.notaLivre <= 5) {
        diag.piores++;
        continue;
      }
      if (res.bloqueio && res.bloqueio.length) diag.soCombinando++;
      const bruto = lista[res.indice];
      const preco = bruto.listing.price || {};
      const precoEx = emExaltados(cot, preco.amount, preco.currency);
      if (precoEx == null) {
        diag.moedaDesconhecida++;
        continue;
      }
      candidatos.push({ grupo: s.slot === "Ring" ? res.slot : s.slot, nomeSlot: s.nome, ...res, ...resumoListagem(bruto), precoEx });
    }
  }
  avisoEspera = null;
  progresso({ etapa: "Escolhendo a melhor combinação para o seu dinheiro", pct: 90 });

  // Hardcore: quem precisa manter 75% é a compra inteira. Um item pode tirar resistência
  // se outro item da mesma compra repuser (a sobra acima de 75% também conta).
  const sobra = (candidatos[0] && candidatos[0].sobra) || {};
  const ELEM = ["FireResist", "ColdResist", "LightningResist"];
  const cabe = (soma) => ELEM.every((k) => (soma[k] || 0) >= -(sobra[k] || 0));
  function montar(excluidos) {
    const ordem = candidatos.filter((c) => !excluidos.has(c)).sort((a, b) => b.notaLivre / Math.max(1, b.precoEx) - a.notaLivre / Math.max(1, a.precoEx));
    const escolhidos = [];
    const soma = {};
    let gastoEx = 0;
    let gastoGold = 0;
    const usados = new Set();
    let mudou = true;
    while (mudou) {
      mudou = false;
      for (const c of ordem) {
        if (escolhidos.includes(c) || usados.has(c.grupo)) continue;
        if (gastoEx + c.precoEx > exaltados || gastoGold + c.taxa > gold) continue;
        const nova = Object.fromEntries(ELEM.map((k) => [k, (soma[k] || 0) + ((c.resBruta || {})[k] || 0)]));
        if (!cabe(nova)) continue; // tiraria resistência sem ninguém repor (ainda)
        escolhidos.push(c);
        usados.add(c.grupo);
        Object.assign(soma, nova);
        gastoEx += c.precoEx;
        gastoGold += c.taxa;
        mudou = true;
      }
    }
    return { escolhidos, gastoEx, gastoGold };
  }
  const excluidos = new Set();
  let m = montar(excluidos);
  let combo = null;
  for (let tent = 0; tent < 4 && m.escolhidos.length; tent++) {
    if (m.escolhidos.length < 2) break;
    const arq = motor.temporario("compra-combo.json", m.escolhidos.map((c) => ({ slot: c.grupo, item: c.bruto.item })));
    const r = await motor.rodar(["combo", "--nome", sync.personagem, "--json", arq]);
    if (!r.ok) break;
    combo = r;
    if (!r.bloqueio || !r.bloqueio.length) break;
    // o PoB disse que o conjunto ainda derruba algo: tira o item que mais tira resistência e refaz
    const pior = [...m.escolhidos].sort((a, b) => ELEM.reduce((t, k) => t + ((a.resBruta || {})[k] || 0), 0) - ELEM.reduce((t, k) => t + ((b.resBruta || {})[k] || 0), 0))[0];
    excluidos.add(pior);
    m = montar(excluidos);
    combo = null;
  }
  // um item sozinho que tira resistência não entra
  if (m.escolhidos.length === 1 && m.escolhidos[0].bloqueio && m.escolhidos[0].bloqueio.length) m = { escolhidos: [], gastoEx: 0, gastoGold: 0 };
  progresso({ etapa: "Pronto", pct: 100 });

  const motivos = [];
  if (!m.escolhidos.length) {
    if (diag.erros.length) motivos.push(...diag.erros);
    if (!diag.achados) motivos.push(`O trade não devolveu nenhum item com vida e resistência até ${Math.floor(exaltados)} ex no seu nível (${sync.nivel}).`);
    else {
      motivos.push(`Achei ${diag.achados} itens à venda até ${Math.floor(exaltados)} ex.`);
      if (diag.caroTaxa) motivos.push(`${diag.caroTaxa} pediam mais gold de taxa do que você tem.`);
      if (diag.piores) motivos.push(`${diag.piores} ficaram piores ou iguais ao que você já usa (simulado no PoB).`);
      if (diag.soCombinando) motivos.push(`${diag.soCombinando} eram melhores mas tiravam resistência, e nenhum outro item da compra repunha.`);
    }
  }
  return {
    exaltados, cotacaoVelha: !!cot.velho,
    gastoEx: m.gastoEx, gastoGold: m.gastoGold, combo, motivos,
    itens: m.escolhidos.map(({ bruto, ...c }) => c),
    alternativas: candidatos.filter((c) => !m.escolhidos.includes(c) && !(c.bloqueio && c.bloqueio.length)).sort((a, b) => b.notaLivre - a.notaLivre).slice(0, 6).map(({ bruto, ...c }) => c),
  };
}

// ---------- Rebuild: "procurar no mercado" com os mods do guia ----------
const CATEGORIA_DO_SLOT = {
  Helmet: "armour.helmet", "Body Armour": "armour.chest", Gloves: "armour.gloves", Boots: "armour.boots", Belt: "accessory.belt",
  Amulet: "accessory.amulet", "Ring 1": "accessory.ring", "Ring 2": "accessory.ring", Ring: "accessory.ring",
  "Weapon 1": "weapon.bow", "Weapon 2": "armour.quiver", "Weapon 1 Swap": "weapon", "Weapon 2 Swap": "armour.quiver",
  "Flask 1": "flask.life", "Flask 2": "flask.mana",
};

async function statsDeTextos(mods) {
  const ms = await carregarStats();
  const out = [];
  for (const linha of mods) {
    const l = linha.replace(/\s*\((implicit|rune|enchant|crafted)\)$/, "").trim();
    const m = ms.find((x) => x.tipo === "explicit" && x.re.test(l));
    if (!m) continue;
    const nums = l.match(m.re).slice(1).map(Number);
    out.push({ id: m.id, valor: nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null, texto: l });
  }
  return out;
}

// quais resistências o item equipado nesse slot dá hoje, POR TIPO (a troca precisa repor cada uma)
function resistenciasDoSlot(sync, slot) {
  const slots = slot === "Ring" ? ["Ring 1", "Ring 2"] : [slot];
  const mapas = slots.map((sl) => {
    const it = (sync.itens || []).find((x) => x.slot === sl);
    const m = { fire: 0, cold: 0, lightning: 0 };
    if (!it || !it.texto) return m;
    for (const x of it.texto.matchAll(/\+(\d+)% to (Fire|Cold|Lightning) Resistance/g)) m[x[2].toLowerCase()] += Number(x[1]);
    for (const x of it.texto.matchAll(/\+(\d+)% to all Elemental Resistances/g)) {
      m.fire += Number(x[1]); m.cold += Number(x[1]); m.lightning += Number(x[1]);
    }
    return m;
  });
  // para anel, a troca sai no anel mais fraco: é ele que precisa ser reposto
  mapas.sort((a, b) => (a.fire + a.cold + a.lightning) - (b.fire + b.cold + b.lightning));
  return mapas[0];
}

// Rebuild: "Melhor opção" — busca, simula TODOS no PoB contra o seu item e devolve só o melhor.
async function melhorItem({ slot, base, mods }, progresso = () => {}) {
  const sync = config.lerJson("sync-ultimo.json", null);
  if (!sync) throw new Error("Faça um Sync na aba Build primeiro.");
  const conta = await logado();
  const stats = await statsDeTextos(mods || []);
  const q = { query: { status: { option: "securable" }, filters: {
    req_filters: { filters: { lvl: { max: sync.nivel } } },
    type_filters: { filters: { rarity: { option: "nonunique" } } },
  } }, sort: { price: "asc" } };
  // a carteira (sacolinha 💰) limita o preço: não recomendo o que você não pode pagar
  const carteira = ((config.ler() || {}).carteira || []).filter((m) => Number(m.qtd) > 0);
  let orcamentoEx = 0;
  if (carteira.length) {
    const cot = await cotacoes();
    orcamentoEx = Math.floor(carteira.reduce((t, m) => t + emExaltados(cot, m.qtd, m.id), 0));
    if (orcamentoEx >= 1) q.query.filters.trade_filters = { filters: { price: { max: orcamentoEx } } };
  }
  const cat = CATEGORIA_DO_SLOT[slot];
  if (cat) q.query.filters.type_filters.filters.category = { option: cat };
  if (stats.length) {
    const filtros = stats.map((x) => ({ id: x.id, value: x.valor != null ? { min: Math.floor(x.valor * 0.7) } : {} }));
    // logado aguenta consulta mais rica (count = "pelo menos N desses mods"); anônimo fica no básico
    q.query.stats = conta
      ? [{ type: "count", value: { min: Math.max(1, Math.ceil(filtros.length * 0.6)) }, filters: filtros }]
      : [{ type: "and", filters: filtros.slice(0, 2) }];
  }
  progresso("Procurando no trade…");
  let r = await buscarEPegar(q, 8);
  // segunda busca: além dos mods pedidos, o candidato repõe a resistência que o item atual dá
  // (sem isso, os mais baratos são sempre vetados no PoB por derrubar o cap)
  const resRepor = resistenciasDoSlot(sync, slot);
  const filtrosRes = Object.entries(resRepor).filter(([, v]) => v >= 10)
    .map(([t, v]) => ({ id: `pseudo.pseudo_total_${t}_resistance`, value: { min: Math.floor(v * 0.8) } }));
  if (filtrosRes.length) {
    const q2 = JSON.parse(JSON.stringify(q));
    q2.query.stats = [...(q2.query.stats || []), { type: "and", filters: filtrosRes }];
    try {
      const r2 = await buscarEPegar(q2, 8);
      const vistos = new Set(r.lista.map((x) => x.id));
      r.lista = r.lista.concat(r2.lista.filter((x) => !vistos.has(x.id)));
      r.total = Math.max(r.total, r2.total);
    } catch (e) { /* a busca extra é bônus: se falhar, segue com a primeira */ }
  }
  if (!r.lista.length && q.query.stats) {
    // nada com os mods do guia: afrouxa para só a categoria, o PoB decide
    delete q.query.stats;
    r = await buscarEPegar(q, 10);
  }
  if (!r.lista.length) return { encontrado: false, motivo: "Ninguém está vendendo nada assim no seu nível agora (dentro do seu orçamento)." };
  r.lista = r.lista.slice(0, 12);
  progresso(`Simulando ${r.lista.length} itens no PoB…`);
  const arq = motor.temporario("melhor-lote.json", r.lista);
  const slotPob = slot === "Ring 1" || slot === "Ring 2" ? "Ring" : slot;
  const sim = await motor.rodar(["simular-lote", "--nome", sync.personagem, "--slot", slotPob, "--json", arq], { timeoutMs: 600000 });
  if (!sim.ok) {
    const e = new Error(sim.erro);
    e.detalhe = sim.detalhe;
    throw e;
  }
  const bons = sim.resultados.filter((x) => !(x.bloqueio && x.bloqueio.length)).sort((a, b) => b.nota - a.nota);
  const melhor = bons[0];
  if (!melhor || melhor.nota <= 5) {
    const vetados = sim.resultados.filter((x) => x.bloqueio && x.bloqueio.length).length;
    const fracos = sim.resultados.length - vetados;
    const partes = [];
    if (vetados) partes.push(`${vetados} derrubavam resistência abaixo de 75% (o seu item atual segura o cap)`);
    if (fracos) partes.push(`${fracos} não melhoram o que você já usa`);
    return { encontrado: false, motivo: `Simulei ${sim.resultados.length} no PoB — ${partes.join("; ")}. O seu item nesse slot está bom: gaste em outro, ou aumente a sacolinha 💰 para abrir opção melhor.` };
  }
  const bruto = r.lista[melhor.indice];
  const { bruto: _x, ...listagem } = resumoListagem(bruto);
  return { encontrado: true, simulados: sim.resultados.length, total: r.total, orcamentoEx, item: { ...melhor, ...listagem }, linkLista: linkDaConsulta(q) };
}

// link de trade para o navegador (lá a pessoa está logada, então pode usar filtro "count")
async function linkReferencia({ slot, base, mods }) {
  const sync = config.lerJson("sync-ultimo.json", null);
  const stats = await statsDeTextos(mods || []);
  const q = { query: { status: { option: "securable" }, filters: {} }, sort: { price: "asc" } };
  const cat = CATEGORIA_DO_SLOT[slot];
  if (cat) q.query.filters.type_filters = { filters: { category: { option: cat } } };
  if (sync) q.query.filters.req_filters = { filters: { lvl: { max: sync.nivel } } };
  if (stats.length) {
    const filtros = stats.map((x) => ({ id: x.id, value: x.valor != null ? { min: Math.floor(x.valor * 0.8) } : {} }));
    q.query.stats = [{ type: "count", value: { min: Math.max(1, Math.ceil(filtros.length * 0.6)) }, filters: filtros }];
  } else if (base) {
    q.query.type = base;
  }
  return { link: linkDaConsulta(q), usados: stats.length };
}

async function logado() {
  const { session } = require("electron");
  const c = await session.defaultSession.cookies.get({ domain: "pathofexile.com", name: "POESESSID" });
  return c.length > 0;
}

module.exports = { logado, melhorItem, lerItem, precificar, avaliar, comprar, liga, cotacoes, linkReferencia, statsDeTextos, linkDaConsulta, emExaltados };
