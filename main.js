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
    if (antes) config.gravarJson("sync-anterior.json", antes);
    config.gravarJson("sync-ultimo.json", r);
  }
  enviar("sync-estado", { status: r.ok ? "ok" : "erro", motivo, resultado: r, anterior: config.lerJson("sync-anterior.json", null) });
  return r;
}

// ---------- janela ----------
function posicionar() {
  const area = screen.getPrimaryDisplay().workArea;
  if (expandido) {
    const altura = Math.round(area.height * 0.92);
    janela.setBounds({ x: area.x + area.width - LARGURA_PAINEL - 16, y: area.y + Math.round((area.height - altura) / 2), width: LARGURA_PAINEL, height: altura });
  } else {
    janela.setBounds({ x: area.x + area.width - TAM_GARRA - 24, y: area.y + 24, width: TAM_GARRA, height: TAM_GARRA });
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
  if (/^https:\/\/(www\.)?(pathofexile\.com|pobb\.in|poe\.ninja|maxroll\.gg|mobalytics\.gg|poe2db\.tw|github\.com|claude\.ai|console\.anthropic\.com|platform\.claude\.com|platform\.openai\.com)\//.test(url)) {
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
  enviar("mercado-item", { modo, texto });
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

// ---------- comunicação com a tela ----------
function configSegura() {
  const c = config.ler();
  return { ...c, temChave: { anthropic: config.temChave("anthropic"), openai: config.temChave("openai") } };
}

const protegido = (fn) => async (...a) => {
  try {
    return { ok: true, ...(await fn(...a)) };
  } catch (e) {
    return { ok: false, erro: e.message };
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
    fs.writeFileSync(saida, (await janela.webContents.capturePage()).toPNG());
    app.quit();
  });
}

// ---------- ciclo de vida ----------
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
