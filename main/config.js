// Configurações do Quimera (Ajustes) e arquivos de dados locais.
// Chaves de IA ficam cifradas pelo Windows (safeStorage): nunca em texto puro no disco.
const { app, safeStorage } = require("electron");
const fs = require("fs");
const path = require("path");
const os = require("os");

const RAIZ = path.join(__dirname, "..");
const PASTA = app.isPackaged ? path.join(app.getPath("userData"), "dados") : path.join(RAIZ, "dados");
fs.mkdirSync(PASTA, { recursive: true });

const PADRAO = {
  python: "python",
  pob: path.join(os.homedir(), "Documents", "PoE2", "Path of Building PoE2"),
  cofreLogin: "", // vazio = o Quimera guarda o próprio login
  personagem: "", // vazio = o personagem mais recente da conta
  spiritMissoes: 0, // Spirit de missões que o PoB não conta (ex.: 60)
  syncAutomatico: true,
  liga: "",
  ia: { provedor: "claude-code", modelo: "claude-haiku-5-5", limiteSemanalUSD: 5 },
};

function arq(nome) {
  return path.join(PASTA, nome);
}

function lerJson(nome, padrao) {
  try {
    return JSON.parse(fs.readFileSync(arq(nome), "utf-8"));
  } catch {
    return padrao;
  }
}

function gravarJson(nome, dados) {
  const destino = arq(nome);
  const tmp = destino + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(dados, null, 1), "utf-8");
  fs.renameSync(tmp, destino); // troca de uma vez: arquivo nunca fica pela metade
}

function ler() {
  const c = lerJson("config.json", {});
  return { ...PADRAO, ...c, ia: { ...PADRAO.ia, ...(c.ia || {}) } };
}

function gravar(nova) {
  const atual = ler();
  const junto = { ...atual, ...nova, ia: { ...atual.ia, ...(nova.ia || {}) } };
  gravarJson("config.json", junto);
  return junto;
}

// ---------- chaves de API (cifradas) ----------
function gravarChave(provedor, chave) {
  const chaves = lerJson("chaves.json", {});
  if (!chave) delete chaves[provedor];
  else chaves[provedor] = safeStorage.encryptString(chave).toString("base64");
  gravarJson("chaves.json", chaves);
}

function lerChave(provedor) {
  const c = lerJson("chaves.json", {})[provedor];
  if (!c) return null;
  try {
    return safeStorage.decryptString(Buffer.from(c, "base64"));
  } catch {
    return null;
  }
}

function temChave(provedor) {
  return !!lerJson("chaves.json", {})[provedor];
}

module.exports = { PASTA, RAIZ, arq, lerJson, gravarJson, ler, gravar, gravarChave, lerChave, temChave };
