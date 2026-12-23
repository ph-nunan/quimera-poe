// Quimera: processo principal.
// Janela do overlay, atalhos, leitura do log do jogo, Sync automático com o PoB,
// mercado (Ctrl+D / Ctrl+F / compra), IA (Ao vivo) e Ajustes.
const { app, BrowserWindow, globalShortcut, ipcMain, screen, clipboard, shell, dialog, desktopCapturer } = require("electron");
const fs = require("fs");
const os = require("os");
const path = require("path");
const config = require("./main/config");
const motor = require("./main/motor");
const mercado = require("./main/mercado");
const ia = require("./main/ia");
const foco = require("./main/foco");

const RAIZ = __dirname;
const LOG_PADRAO = "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt";
const TAM_GARRA = 92;
const LARGURA_PAINEL = 520;
const SYNC_A_CADA_MS = 10 * 60 * 1000;

let janela = null;
let visivel = false;
let expandido = false;
let areaAtual = null;
let syncRodando = false;
let atalhosDoJogo = false;

function enviar(canal, dados) {
  if (janela && !janela.isDestroyed()) janela.webContents.send(canal, dados);
}

// ---------- progresso e campanha ----------
function lerProgresso() {
  return config.lerJson("progresso.json", { feitos: {}, atoAberto: null, mostrarPulaveis: true, mostrarFeitos: true, abertos: {} });
}

function lerCampanha() {
  const arq = process.env.QUIMERA_CAMPANHA || path.join(RAIZ, "dados-campanha", "campanha-1.0.json");
  try {
    return { ok: true, dados: JSON.parse(fs.readFileSync(arq, "utf-8")), arquivo: arq };
  } catch (e) {
    return { ok: false, erro: e.code === "ENOENT" ? "arquivo da campanha não existe" : e.message, arquivo: arq };
  }
}

// ---------- log do jogo: em que área você está ----------
function caminhoLog() {
  try {
    const cfg = path.join(process.env.APPDATA || "", "exiled-exchange-2", "apt-data", "config.json");
    const c = JSON.parse(fs.readFileSync(cfg, "utf-8"));
    if (c.clientLog && fs.existsSync(c.clientLog)) return c.clientLog;
  } catch {}
  return LOG_PADRAO;
}

const RE_AREA = /Generating level (\d+) area "([^"]+)"/g;
function ultimaArea(texto) {
  let m;
  let achou = null;
  RE_AREA.lastIndex = 0;
  while ((m = RE_AREA.exec(texto))) achou = { areaId: m[2], nivelArea: Number(m[1]) };
  return achou;
}

function lerTrecho(arq, inicio, fim) {
  const fd = fs.openSync(arq, "r");
  const buf = Buffer.alloc(fim - inicio);
  fs.readSync(fd, buf, 0, buf.length, inicio);
  fs.closeSync(fd);
  return buf.toString("utf-8");
}

function vigiarLog() {
  const arq = caminhoLog();
  if (!fs.existsSync(arq)) return;
  let pos = 0;
  try {
    const tam = fs.statSync(arq).size;
    const a = ultimaArea(lerTrecho(arq, Math.max(0, tam - 2 * 1024 * 1024), tam));
    if (a) areaAtual = a;
    pos = tam;
  } catch {}
  setInterval(() => {
    try {
      const tam = fs.statSync(arq).size;
      if (tam < pos) pos = 0;
      if (tam === pos) return;
      const a = ultimaArea(lerTrecho(arq, pos, tam));
      pos = tam;
      if (a) {
        areaAtual = a;
        enviar("area", areaAtual);
      }
    } catch {}
  }, 1500);
}

// Ato pela área: G4_3 → 4; fora da campanha (endgame) → 7
function atoDaArea() {
  if (!areaAtual) return 0;
  const m = /^G(\d+)_/.exec(areaAtual.areaId);
  if (m) return Number(m[1]);
  if (/Endgame|^Map/i.test(areaAtual.areaId)) return 7;
  return 0;
}

// ---------- Sync com o PoB ----------
async function sincronizar(motivo) {
  if (syncRodando) return { ok: false, erro: "Já tem um Sync rodando." };
  syncRodando = true;
  enviar("sync-estado", { status: "carregando", motivo });
  const c = config.ler();
  const args = ["sync"];
  if (c.personagem) args.push("--nome", c.personagem);
  const ato = atoDaArea();
  if (ato) args.push("--ato", String(ato));
  if (c.spiritMissoes) args.push("--spirit-extra", String(c.spiritMissoes));
  let r;
  try {
    r = await motor.rodar(args);
  } catch (e) {
    r = { ok: false, codigo: "ERRO", erro: e.message };
  }
  syncRodando = false;
  if (r.ok) {
    const antes = config.lerJson("sync-ultimo.json", null);
    if (r.offline && antes) {
      // servidor fora do ar: o motor mediu o último personagem salvo; a liga vem do Sync anterior
      r.liga = r.liga || antes.liga;
      if (antes.offline) r.quando = antes.quando; // não "rejuvenesce" o dado a cada tentativa
    }
    if (antes && !antes.offline) config.gravarJson("sync-anterior.json", antes);
    config.gravarJson("sync-ultimo.json", r);
  }
  enviar("sync-estado", { status: r.ok ? "ok" : "erro", motivo, resultado: r, anterior: config.lerJson("sync-anterior.json", null) });
  return r;
}

// ---------- janela ----------
// A garra e o painel lembram onde você deixou cada um (arrastando). Sem posição salva: canto direito.
function dentroDaTela(x, y, w, h) {
  const area = screen.getDisplayNearestPoint({ x: Math.round(x + w / 2), y: Math.round(y + h / 2) }).workArea;
  return {
    x: Math.round(Math.min(Math.max(x, area.x), area.x + area.width - w)),
    y: Math.round(Math.min(Math.max(y, area.y), area.y + area.height - h)),
  };
}

function tamanhoAtual() {
  if (!expandido) return { w: TAM_GARRA, h: TAM_GARRA };
  const area = screen.getPrimaryDisplay().workArea;
  return { w: LARGURA_PAINEL, h: Math.round(area.height * 0.92) };
}

function posicionar() {
  const area = screen.getPrimaryDisplay().workArea;
  const c = config.ler();
  const { w, h } = tamanhoAtual();
  const salva = expandido ? c.posPainel : c.posGarra;
  const padrao = expandido
    ? { x: area.x + area.width - w - 16, y: area.y + Math.round((area.height - h) / 2) }
    : { x: area.x + area.width - w - 24, y: area.y + 24 };
  const p = salva ? dentroDaTela(salva.x, salva.y, w, h) : padrao;
  janela.setBounds({ x: p.x, y: p.y, width: w, height: h });
}

// arrastar: a tela avisa início/fim; enquanto isso o Quimera segue o mouse
let arrasto = null;
function arrastar(fase) {
  if (!janela) return;
  if (fase === "inicio") {
    const b = janela.getBounds();
    const m = screen.getCursorScreenPoint();
    clearInterval(arrasto && arrasto.timer);
    arrasto = { x: b.x, y: b.y, w: b.width, h: b.height, mx: m.x, my: m.y };
    arrasto.timer = setInterval(() => {
      const c = screen.getCursorScreenPoint();
      const p = dentroDaTela(arrasto.x + c.x - arrasto.mx, arrasto.y + c.y - arrasto.my, arrasto.w, arrasto.h);
      janela.setBounds({ x: p.x, y: p.y, width: arrasto.w, height: arrasto.h });
    }, 16);
  } else if (fase === "fim" && arrasto) {
    clearInterval(arrasto.timer);
    const b = janela.getBounds();
    const moveu = Math.abs(b.x - arrasto.x) + Math.abs(b.y - arrasto.y) > 3;
    arrasto = null;
    if (moveu) config.gravar(expandido ? { posPainel: { x: b.x, y: b.y } } : { posGarra: { x: b.x, y: b.y } });
  }
}

function criarJanela() {
  janela = new BrowserWindow({
    width: TAM_GARRA, height: TAM_GARRA, show: false, frame: false, transparent: true, resizable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, backgroundColor: "#00000000",
    icon: path.join(RAIZ, "build", "icon.png"),
    webPreferences: { preload: path.join(RAIZ, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  janela.setAlwaysOnTop(true, "screen-saver");
  janela.setVisibleOnAllWorkspaces(true);
  janela.loadFile(path.join(RAIZ, "renderer", "index.html"));
  // links externos sempre no navegador, nunca dentro do overlay
  janela.webContents.setWindowOpenHandler(({ url }) => {
    abrirLink(url);
    return { action: "deny" };
  });
  posicionar();
}

function mostrar({ expandir = null, aba = null } = {}) {
  if (expandir !== null) expandido = expandir;
  posicionar();
  janela.showInactive(); // aparece sem roubar o foco do jogo
  visivel = true;
  enviar("mostrou", { expandido, area: areaAtual, aba });
}

function alternar() {
  if (!janela) return;
  if (visivel) {
    janela.hide();
    visivel = false;
  } else mostrar();
}

function abrirLink(url) {
  // só abre sites conhecidos: o overlay não vira atalho para qualquer página
  if (/^https:\/\/([\w-]+\.)*(pathofexile\.com|pobb\.in|poe\.ninja|maxroll\.gg|mobalytics\.gg|poe2db\.tw|poe2wiki\.net|poewiki\.net|reddit\.com|youtube\.com|youtu\.be|github\.com|claude\.ai|console\.anthropic\.com|platform\.claude\.com|platform\.openai\.com)\//.test(url)) {
    shell.openExternal(url);
    return true;
  }
  return false;
}

// ---------- atalhos que só valem dentro do jogo ----------
async function atalhoMercado(modo) {
  const antes = clipboard.readText();
  await foco.copiarItem();
  await new Promise((r) => setTimeout(r, 120));
  const texto = clipboard.readText();
  mostrar({ expandir: true, aba: "mercado" });
  if (!texto || !/^(Item Class|Rarity):/m.test(texto) || (texto === antes && !/^(Item Class|Rarity):/m.test(antes))) {
    enviar("mercado-item", { modo, erro: "Não consegui copiar o item. Deixe o mouse em cima do item e aperte de novo." });
    return;
  }
  // Ctrl+D = diagnóstico completo; Ctrl+F = só a simulação rápida no PoB
  enviar("mercado-item", { modo: modo === "preco" ? "diagnostico" : modo, texto });
}

function atualizarAtalhosDoJogo(noJogo) {
  if (noJogo === atalhosDoJogo) return;
  atalhosDoJogo = noJogo;
  if (noJogo) {
    globalShortcut.register("CommandOrControl+D", () => atalhoMercado("preco"));
    globalShortcut.register("CommandOrControl+F", () => atalhoMercado("avaliar"));
  } else {
    globalShortcut.unregister("CommandOrControl+D");
    globalShortcut.unregister("CommandOrControl+F");
  }
}

// ---------- Ao vivo: print da tela ----------
async function printDaTela() {
  const estavaVisivel = visivel;
  if (estavaVisivel) janela.hide();
  await new Promise((r) => setTimeout(r, 250));
  const tam = screen.getPrimaryDisplay().size;
  const escala = Math.min(1, 1600 / tam.width);
  const fontes = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: Math.round(tam.width * escala), height: Math.round(tam.height * escala) } });
  if (estavaVisivel) mostrar({ expandir: true });
  const jpeg = fontes[0].thumbnail.toJPEG(82);
  const arquivo = config.arq("print-ao-vivo.jpg");
  fs.writeFileSync(arquivo, jpeg);
  return { b64: jpeg.toString("base64"), arquivo };
}

// ---------- contexto do jogador para a IA (dados locais, nada pessoal além do jogo) ----------
function faseAtual(ref, nivel) {
  if (!ref) return null;
  return ref.fases.find((f) => nivel >= (f.nivelMin || 1) && nivel <= (f.nivelMax || 100)) || ref.fases[ref.fases.length - 1];
}

function contextoJogador() {
  const s = config.lerJson("sync-ultimo.json", null);
  const ref = config.lerJson("referencia.json", null);
  const linhas = [];
  if (s) {
    const st = s.stats || {};
    linhas.push(`Personagem: ${s.ascendencia || s.classe}, nível ${s.nivel}, liga ${s.liga} (Hardcore se o nome tiver HC), ato ${s.ato} (penalidade de resistência ${s.penalidade}%).`);
    linhas.push(`Habilidade principal: ${(s.skills || [])[0] ? s.skills[0].nome + " " + s.skills[0].dps + " DPS" : "?"}.`);
    linhas.push(`Vida ${st.Life}, ES ${st.EnergyShield}, evasão ${st.Evasion}, armadura ${st.Armour}, resistências fogo/gelo/raio/caos ${st.FireResist}/${st.ColdResist}/${st.LightningResist}/${st.ChaosResist}, Spirit livre ${st.SpiritUnreserved}, Str/Dex/Int ${st.Str}/${st.Dex}/${st.Int}.`);
    if (st.TotalEHP) linhas.push(`eHP ${Math.round(st.TotalEHP)}, maior golpe físico que aguenta ${Math.round(st.PhysicalMaximumHitTaken || 0)}, velocidade de ataque ${st.Speed}, crítico ${st.CritChance}%.`);
    linhas.push("Equipamento atual:");
    for (const it of s.itens || []) linhas.push(`- ${it.slot}: ${[it.nome, it.base].filter(Boolean).join(" / ")}`);
    linhas.push("Gemas: " + (s.gemas || []).map((g) => g.gemas.map((x) => x.nome + (x.suporte ? "" : " " + x.nivel)).join(" + ")).join(" | "));
  }
  const f = s && faseAtual(ref, s.nivel);
  if (ref && f) {
    linhas.push(`Build que segue: ${ref.nome}${ref.autor ? " de " + ref.autor : ""}${ref.link ? " (" + ref.link + ")" : ""}. Fase atual do guia: nível ${f.nivelMin}-${f.nivelMax}.`);
    linhas.push("O guia pede nesta fase: habilidades " + f.skills.map((k) => `${k.nome} [${k.suportes.join(", ")}]`).join("; "));
    linhas.push("Itens do guia nesta fase: " + f.itens.map((i) => `${i.slot}: ${i.base} (${(i.mods || []).join("; ")})`).join(" | "));
    linhas.push("Notáveis do guia: " + f.passivas.filter((p) => p.notavel || p.ascendencia).map((p) => p.nome).join(", "));
  }
  return linhas.join("\n");
}

function contextoCampanha() {
  const s = config.lerJson("sync-ultimo.json", null);
  const camp = lerCampanha();
  if (!camp.ok) return "";
  const ato = atoDaArea() || (s && s.ato) || 1;
  const passos = [];
  const andar = (l) => (l || []).forEach((p) => { passos.push(p); andar(p.sub); });
  for (const a of camp.dados.atos) {
    const n = Number(String(a.id).replace(/\D/g, "")) || 0;
    if (n >= ato - 1 && n <= ato + 1) andar(a.passos);
  }
  return passos.map((p) => `- [${p.zona}] ${p.titulo}: ${p.detalhe || ""}${p.recompensa ? " → recompensa: " + p.recompensa : ""}`).join("\n");
}

const TOM =
  "Responda em português do Brasil, curto, em tópicos, sem jargão sem explicar (explique termo técnico em poucas palavras). " +
  "Separe o que é fato medido (dados do PoB/trade abaixo) do que é opinião. Se não souber, diga que não sabe; nunca invente nome de NPC, recompensa ou preço. " +
  "O jogador está no Hardcore: defesa e resistência em 75% vêm antes de dano.";

// ---------- comunicação com a tela ----------
function configSegura() {
  const c = config.ler();
  return { ...c, temChave: { anthropic: config.temChave("anthropic"), openai: config.temChave("openai") } };
}

// o primeiro argumento do ipcMain.handle é o evento: fica de fora
const protegido = (fn) => async (_evento, ...a) => {
  try {
    return { ok: true, ...(await fn(...a)) };
  } catch (e) {
    return { ok: false, erro: e.message, detalhe: e.detalhe };
  }
};

ipcMain.handle("estado-inicial", () => ({
  campanha: lerCampanha(),
  progresso: lerProgresso(),
  area: areaAtual,
  config: configSegura(),
  sync: config.lerJson("sync-ultimo.json", null),
  syncAnterior: config.lerJson("sync-anterior.json", null),
  referencia: config.lerJson("referencia.json", null),
  uso: ia.resumoUso(),
  modelos: ia.MODELOS,
  pastaDados: config.PASTA,
  versao: app.getVersion(),
  syncRodando,
}));

ipcMain.handle("salvar-progresso", (_e, dados) => {
  config.gravarJson("progresso.json", dados);
  return true;
});
ipcMain.handle("recarregar-campanha", () => lerCampanha());
ipcMain.handle("config-gravar", (_e, nova) => {
  config.gravar(nova);
  return configSegura();
});
ipcMain.handle("chave-gravar", (_e, provedor, chave) => {
  config.gravarChave(provedor, chave);
  return configSegura();
});
ipcMain.handle("listar-personagens", () => motor.rodar(["listar"]));
ipcMain.handle("sync-agora", () => sincronizar("botão"));
ipcMain.handle("escolher-arquivos-build", async () => {
  const r = await dialog.showOpenDialog(janela, {
    title: "Escolha os arquivos .build (planejador de build do jogo)",
    defaultPath: path.join(os.homedir(), "Documents", "My Games", "Path of Exile 2", "BuildPlanner"),
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "Build do jogo", extensions: ["build"] }],
  });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle("importar", async (_e, alvos) => {
  const r = await motor.rodar(["importar", ...alvos], { timeoutMs: 120000 });
  if (r.ok) sincronizar("build importada"); // já mede contra a referência nova
  return r;
});
ipcMain.handle("mercado-preco", protegido((texto) => mercado.precificar(texto)));
ipcMain.handle("mercado-avaliar", protegido((texto) => mercado.avaliar(texto)));
ipcMain.handle("compra", protegido((params) => mercado.comprar(params, (p) => enviar("compra-progresso", p))));
ipcMain.handle("abrir-link", (_e, url) => abrirLink(url));
ipcMain.handle("aovivo", async (_e, pergunta, contexto) => {
  try {
    const print = await printDaTela();
    const sistema =
      "Você é o Quimera, um assistente de Path of Exile 2 que vê a tela do jogador. Responda em português do Brasil, " +
      "curto e direto, em tópicos. Sem jargão sem explicar. Diga o que você vê no print e o que o jogador deve fazer agora, " +
      "comparando com a build de referência dele. Se não der para ver algo no print, diga que não dá.";
    const texto = `Contexto do jogador (dados do Quimera):\n${contexto}\n\nPergunta: ${pergunta || "O que você vê na minha tela e o que eu devo fazer agora?"}`;
    const r = await ia.perguntar({ sistema, texto, imagemB64: print.b64, arquivoImagem: print.arquivo });
    return { ok: true, texto: r.texto, uso: ia.resumoUso() };
  } catch (e) {
    return { ok: false, erro: e.message, uso: ia.resumoUso() };
  }
});
ipcMain.handle("uso", () => ia.resumoUso());
ipcMain.handle("cotacoes", protegido(() => mercado.cotacoes()));
ipcMain.handle("buscar-referencia", protegido(async (pedido) => {
  const r = await mercado.linkReferencia(pedido);
  abrirLink(r.link);
  return r;
}));
ipcMain.handle("ler-item", protegido((texto) => ({ item: mercado.lerItem(texto) })));
ipcMain.handle("melhor-item", protegido((pedido) => mercado.melhorItem(pedido, (etapa) => enviar("melhor-progresso", { slot: pedido.slot, etapa }))));

// Ctrl+D: a parte da IA do diagnóstico (o preço e a simulação no PoB a tela pede à parte)
ipcMain.handle("diagnostico-ia", async (_e, texto, extras) => {
  try {
    const item = mercado.lerItem(texto);
    const missao = /quest/i.test(item.classe || "") || /quest item|missão/i.test(texto);
    const sistema =
      "Você é o Quimera, assistente de Path of Exile 2 (versão 1.0). O jogador apertou Ctrl+D em cima de um item e quer um diagnóstico completo. " + TOM +
      "\nUse exatamente estes títulos, nesta ordem, cada um com 1 a 4 tópicos:\n" +
      "## O que é\n## O que faz\n" + (missao ? "## Missão: onde entregar e qual recompensa escolher\n" : "") +
      "## Na sua build\n## O que fazer com ele\n" +
      "Em 'Na sua build', diga se entra na build que ele segue (o guia), em qual espaço e por quê; use a simulação do PoB quando vier. " +
      (missao ? "Em 'Missão', diga o NPC, a ZONA/MAPA EXATO onde ele está agora e como chegar (waypoint ou barco mais próximo); se o NPC muda de lugar conforme a história, diga cada caso (ex.: antes e depois de um chefe). Se houver escolha de recompensa, qual escolher para ESTA build e por quê. Se a fonte não disser o lugar, diga que não achou — nunca invente. Se pesquisar, cite a fonte. " : "") +
      "Em 'O que fazer', escolha uma: equipar, vender (diga o preço visto), guardar para depois, entregar na missão, usar como material, ou descartar.";
    const contexto = `${contextoJogador()}\n\nPassos da campanha perto de onde ele está:\n${contextoCampanha()}`;
    const pedido = `Texto do item (copiado do jogo):\n${texto}\n\n${extras ? "Já medido pelo Quimera:\n" + extras + "\n\n" : ""}Dados do jogador:\n${contexto}`;
    const r = await ia.perguntar({ sistema, texto: pedido, web: missao, limiteMs: 300000 });
    return { ok: true, texto: r.texto, missao, uso: ia.resumoUso() };
  } catch (e) {
    return { ok: false, erro: e.message, uso: ia.resumoUso() };
  }
});

// Build: pesquisa "qual a melhor opção para mim agora" com evidências, comparando com o guia
ipcMain.handle("pesquisa-build", async (_e, foco) => {
  try {
    const sistema =
      "Você é o Quimera, assistente de Path of Exile 2 (versão 1.0, liga atual). Faça uma pesquisa na internet (guias, poe.ninja builds, reddit, vídeos) " +
      "para saber o que é mais eficiente para ESTE personagem, NESTE nível e NESTE ponto da campanha, e compare com o que o guia que ele segue pede. " + TOM +
      "\nUse exatamente estes títulos:\n## O que o guia pede agora\n## O que a comunidade está usando (evidências)\n## Recomendação: guia, alternativa ou meio-termo\n## O que comprar primeiro\n## Fontes\n" +
      "Em evidências, cada tópico com o dado e de onde veio (site e o que diz). Diga quando a evidência é fraca ou antiga. " +
      "Na recomendação, diga claramente se é para seguir o guia, trocar algo, ou um meio-termo, e o ganho esperado. " +
      "No fim, um bloco ```json com {\"compras\":[{\"slot\":\"Gloves|Boots|Helmet|Body Armour|Belt|Amulet|Ring|Weapon 1|Weapon 2\",\"nome\":\"o que é\",\"mods\":[\"mods no formato do jogo, ex.: +80 to maximum Life\"],\"porque\":\"uma frase\",\"prioridade\":1}]} " +
      "com no máximo 5 itens, do mais importante para o menos. Use mods que existem no PoE 2 escritos como no jogo.";
    const pedido = `${foco ? "Foco do jogador: " + foco + "\n\n" : ""}Dados do jogador:\n${contextoJogador()}`;
    const r = await ia.perguntar({ sistema, texto: pedido, web: true, limiteMs: 600000 });
    let compras = [];
    const m = /```json\s*([\s\S]*?)```/.exec(r.texto || "");
    if (m) {
      try {
        compras = (JSON.parse(m[1]).compras || []).slice(0, 5);
      } catch {}
    }
    const texto = (r.texto || "").replace(/```json[\s\S]*?```/, "").trim();
    const resultado = { quando: Date.now(), foco: foco || "", texto, compras, nivel: (config.lerJson("sync-ultimo.json", {}) || {}).nivel };
    config.gravarJson("pesquisa-build.json", resultado);
    return { ok: true, ...resultado, uso: ia.resumoUso() };
  } catch (e) {
    return { ok: false, erro: e.message, uso: ia.resumoUso() };
  }
});
ipcMain.handle("pesquisa-ultima", () => config.lerJson("pesquisa-build.json", null));
ipcMain.on("arrastar", (_e, fase) => arrastar(fase));

// Entrar no site da GGG (opcional, igual ao Exiled Exchange): janela normal com a página oficial.
// A senha é digitada no site da GGG; o Quimera só guarda o cookie de sessão que o site cria.
let janelaLogin = null;
ipcMain.handle("trade-logado", async () => ({ ok: true, logado: await mercado.logado() }));
ipcMain.handle("trade-entrar", () => new Promise((resolve) => {
  if (janelaLogin && !janelaLogin.isDestroyed()) {
    janelaLogin.focus();
    return resolve({ ok: false, erro: "A janela de login já está aberta." });
  }
  janelaLogin = new BrowserWindow({ width: 900, height: 780, title: "Entrar no Path of Exile (site oficial)", autoHideMenuBar: true, alwaysOnTop: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  janelaLogin.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  janelaLogin.loadURL("https://www.pathofexile.com/login");
  const conferir = async () => {
    const url = janelaLogin.webContents.getURL();
    if (!/\/login/.test(url) && (await mercado.logado())) {
      janelaLogin.close();
    }
  };
  janelaLogin.webContents.on("did-navigate", conferir);
  janelaLogin.on("closed", async () => {
    janelaLogin = null;
    resolve({ ok: true, logado: await mercado.logado() });
  });
}));
ipcMain.handle("trade-sair", async () => {
  const { session } = require("electron");
  await session.defaultSession.cookies.remove("https://www.pathofexile.com", "POESESSID");
  return { ok: true, logado: false };
});
ipcMain.on("expandir", (_e, valor) => {
  expandido = !!valor;
  posicionar();
});
ipcMain.on("esconder", () => {
  if (visivel) alternar();
});

// ---------- teste visual (QUIMERA_TESTE=arquivo.png): abre o painel, salva um print, fecha ----------
function testeVisual(saida) {
  janela.webContents.once("did-finish-load", async () => {
    await new Promise((r) => setTimeout(r, 1200)); // a tela termina de carregar o estado
    mostrar({ expandir: true, aba: process.env.QUIMERA_TESTE_ABA || null });
    await new Promise((r) => setTimeout(r, Number(process.env.QUIMERA_TESTE_ESPERA || 1800)));
    if (process.env.QUIMERA_TESTE_JS) {
      await janela.webContents.executeJavaScript(process.env.QUIMERA_TESTE_JS).catch((e) => console.error(e));
      await new Promise((r) => setTimeout(r, Number(process.env.QUIMERA_TESTE_ESPERA2 || 600)));
    }
    fs.writeFileSync(saida, (await janela.webContents.capturePage()).toPNG());
    app.quit();
  });
}

// ---------- ciclo de vida ----------
// teste visual roda com perfil próprio: não briga com o Quimera que já está aberto
if (process.env.QUIMERA_TESTE) app.setPath("userData", path.join(os.tmpdir(), "quimera-teste"));
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(() => {
    criarJanela();
    vigiarLog();
    if (!globalShortcut.register("Shift+Space", alternar)) console.error("Shift+Espaço já está em uso por outro programa.");
    if (process.env.QUIMERA_TESTE) return testeVisual(process.env.QUIMERA_TESTE);
    foco.iniciar((_titulo, noJogo) => atualizarAtalhosDoJogo(noJogo));
    // Sync automático: um logo ao abrir e depois a cada 10 minutos
    setTimeout(() => config.ler().syncAutomatico && sincronizar("automático"), 8000);
    setInterval(() => config.ler().syncAutomatico && sincronizar("automático"), SYNC_A_CADA_MS);
  });
  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    foco.parar();
  });
  app.on("window-all-closed", () => app.quit());
}
