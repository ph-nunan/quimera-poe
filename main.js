// Quimera: processo principal.
// Cuida da janela do overlay, do atalho Shift+Espaço, da leitura do log do jogo
// (para saber em que área você está) e do arquivo local de progresso.
const { app, BrowserWindow, globalShortcut, ipcMain, screen } = require("electron");
const fs = require("fs");
const path = require("path");

const RAIZ = __dirname;
// No .exe a pasta do app é só leitura: o progresso vai para %APPDATA%\Quimera\dados
const PASTA_DADOS = app.isPackaged ? path.join(app.getPath("userData"), "dados") : path.join(RAIZ, "dados");
const ARQ_PROGRESSO = path.join(PASTA_DADOS, "progresso.json");
const PASTA_CAMPANHA = path.join(RAIZ, "dados-campanha");
const LOG_PADRAO =
  "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt";

const TAM_GARRA = 92; // janela recolhida: só o ícone
const LARGURA_PAINEL = 500;

let janela = null;
let visivel = false;
let expandido = false;
let areaAtual = null;

// ---------- progresso local ----------
function lerProgresso() {
  try {
    return JSON.parse(fs.readFileSync(ARQ_PROGRESSO, "utf-8"));
  } catch {
    return { feitos: {}, atoAberto: null, mostrarPulaveis: true, abertos: {} };
  }
}

function salvarProgresso(dados) {
  fs.mkdirSync(PASTA_DADOS, { recursive: true });
  // grava num temporário e renomeia: se o PC desligar no meio, o arquivo antigo não corrompe
  const tmp = ARQ_PROGRESSO + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(dados, null, 2), "utf-8");
  fs.renameSync(tmp, ARQ_PROGRESSO);
}

// ---------- dados da campanha ----------
function lerCampanha() {
  // QUIMERA_CAMPANHA permite testar com outro arquivo
  const arq = process.env.QUIMERA_CAMPANHA || path.join(PASTA_CAMPANHA, "campanha-1.0.json");
  try {
    return { ok: true, dados: JSON.parse(fs.readFileSync(arq, "utf-8")), arquivo: arq };
  } catch (e) {
    return { ok: false, erro: e.code === "ENOENT" ? "arquivo da campanha ainda não existe" : e.message, arquivo: arq };
  }
}

// ---------- log do jogo ----------
function caminhoLog() {
  // usa o mesmo caminho configurado no Exiled Exchange, se existir
  try {
    const cfg = path.join(process.env.APPDATA || "", "exiled-exchange-2", "apt-data", "config.json");
    const c = JSON.parse(fs.readFileSync(cfg, "utf-8"));
    if (c.clientLog && fs.existsSync(c.clientLog)) return c.clientLog;
  } catch {}
  return LOG_PADRAO;
}

const RE_AREA = /Generating level (\d+) area "([^"]+)"/g;

function ultimaArea(texto) {
  let m, achou = null;
  RE_AREA.lastIndex = 0;
  while ((m = RE_AREA.exec(texto))) achou = { areaId: m[2], nivelArea: Number(m[1]) };
  return achou;
}

function vigiarLog() {
  const arq = caminhoLog();
  if (!fs.existsSync(arq)) return;
  let pos = 0;
  // começo: lê só o final do arquivo (o log tem dezenas de MB)
  try {
    const tam = fs.statSync(arq).size;
    const inicio = Math.max(0, tam - 2 * 1024 * 1024);
    const fd = fs.openSync(arq, "r");
    const buf = Buffer.alloc(tam - inicio);
    fs.readSync(fd, buf, 0, buf.length, inicio);
    fs.closeSync(fd);
    pos = tam;
    const a = ultimaArea(buf.toString("utf-8"));
    if (a) areaAtual = a;
  } catch {}

  // depois: a cada 1,5 s lê só o que foi acrescentado
  setInterval(() => {
    try {
      const tam = fs.statSync(arq).size;
      if (tam < pos) pos = 0; // o jogo recriou o log
      if (tam === pos) return;
      const fd = fs.openSync(arq, "r");
      const buf = Buffer.alloc(tam - pos);
      fs.readSync(fd, buf, 0, buf.length, pos);
      fs.closeSync(fd);
      pos = tam;
      const a = ultimaArea(buf.toString("utf-8"));
      if (a) {
        areaAtual = a;
        if (janela) janela.webContents.send("area", areaAtual);
      }
    } catch {}
  }, 1500);
}

// ---------- janela ----------
function posicionar() {
  const area = screen.getPrimaryDisplay().workArea;
  if (expandido) {
    const altura = Math.round(area.height * 0.9);
    janela.setBounds({
      x: area.x + area.width - LARGURA_PAINEL - 16,
      y: area.y + Math.round((area.height - altura) / 2),
      width: LARGURA_PAINEL,
      height: altura,
    });
  } else {
    janela.setBounds({
      x: area.x + area.width - TAM_GARRA - 24,
      y: area.y + 24,
      width: TAM_GARRA,
      height: TAM_GARRA,
    });
  }
}

function criarJanela() {
  janela = new BrowserWindow({
    width: TAM_GARRA,
    height: TAM_GARRA,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(RAIZ, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // nível "screen-saver" fica por cima de jogo em tela cheia em janela
  janela.setAlwaysOnTop(true, "screen-saver");
  janela.setVisibleOnAllWorkspaces(true);
  janela.loadFile(path.join(RAIZ, "renderer", "index.html"));
  posicionar();
}

function alternar() {
  if (!janela) return;
  if (visivel) {
    janela.hide();
    visivel = false;
  } else {
    posicionar();
    janela.showInactive(); // aparece sem roubar o foco do jogo
    visivel = true;
    janela.webContents.send("mostrou", { expandido, area: areaAtual });
  }
}

// ---------- comunicação com a tela ----------
ipcMain.handle("estado-inicial", () => ({
  campanha: lerCampanha(),
  progresso: lerProgresso(),
  area: areaAtual,
  arquivoProgresso: ARQ_PROGRESSO,
  logDoJogo: caminhoLog(),
}));

ipcMain.handle("salvar-progresso", (_e, dados) => {
  salvarProgresso(dados);
  return true;
});

ipcMain.handle("recarregar-campanha", () => lerCampanha());

ipcMain.on("expandir", (_e, valor) => {
  expandido = !!valor;
  posicionar();
  if (expandido) janela.focus(); // painel aberto: recebe clique e rolagem
});

ipcMain.on("esconder", () => {
  if (visivel) alternar();
});

// ---------- teste visual: abre o painel, salva um print e fecha ----------
function testeVisual(saida) {
  janela.webContents.once("did-finish-load", async () => {
    alternar();
    if (process.env.QUIMERA_TESTE_GARRA) {
      await new Promise((r) => setTimeout(r, 800));
      fs.writeFileSync(saida.replace(/\.png$/, "-garra.png"), (await janela.webContents.capturePage()).toPNG());
    }
    janela.webContents.executeJavaScript('document.getElementById("garra").click()');
    await new Promise((r) => setTimeout(r, 1500));
    const img = await janela.webContents.capturePage();
    fs.writeFileSync(saida, img.toPNG());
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
    const ok = globalShortcut.register("Shift+Space", alternar);
    if (process.env.QUIMERA_TESTE) testeVisual(process.env.QUIMERA_TESTE);
    if (!ok) console.error("Não consegui registrar Shift+Espaço: outro programa já usa esse atalho.");
  });
  app.on("will-quit", () => globalShortcut.unregisterAll());
  app.on("window-all-closed", () => app.quit());
}
