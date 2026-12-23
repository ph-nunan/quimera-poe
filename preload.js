// Ponte segura entre a tela (renderer) e o processo principal.
const { contextBridge, ipcRenderer } = require("electron");

const ouvir = (canal) => (fn) => ipcRenderer.on(canal, (_e, d) => fn(d));

contextBridge.exposeInMainWorld("quimera", {
  estadoInicial: () => ipcRenderer.invoke("estado-inicial"),
  salvarProgresso: (d) => ipcRenderer.invoke("salvar-progresso", d),
  recarregarCampanha: () => ipcRenderer.invoke("recarregar-campanha"),
  gravarConfig: (c) => ipcRenderer.invoke("config-gravar", c),
  gravarChave: (p, k) => ipcRenderer.invoke("chave-gravar", p, k),
  listarPersonagens: () => ipcRenderer.invoke("listar-personagens"),
  syncAgora: () => ipcRenderer.invoke("sync-agora"),
  escolherArquivosBuild: () => ipcRenderer.invoke("escolher-arquivos-build"),
  importar: (alvos) => ipcRenderer.invoke("importar", alvos),
  precificar: (t) => ipcRenderer.invoke("mercado-preco", t),
  avaliar: (t) => ipcRenderer.invoke("mercado-avaliar", t),
  comprar: (p) => ipcRenderer.invoke("compra", p),
  abrirLink: (u) => ipcRenderer.invoke("abrir-link", u),
  aoVivo: (pergunta, contexto) => ipcRenderer.invoke("aovivo", pergunta, contexto),
  uso: () => ipcRenderer.invoke("uso"),
  cotacoes: () => ipcRenderer.invoke("cotacoes"),
  buscarReferencia: (p) => ipcRenderer.invoke("buscar-referencia", p),
  lerItem: (t) => ipcRenderer.invoke("ler-item", t),
  diagnosticoIA: (t, extras) => ipcRenderer.invoke("diagnostico-ia", t, extras),
  pesquisaBuild: (foco) => ipcRenderer.invoke("pesquisa-build", foco),
  pesquisaUltima: () => ipcRenderer.invoke("pesquisa-ultima"),
  arrastar: (fase) => ipcRenderer.send("arrastar", fase),
  tradeLogado: () => ipcRenderer.invoke("trade-logado"),
  tradeEntrar: () => ipcRenderer.invoke("trade-entrar"),
  tradeSair: () => ipcRenderer.invoke("trade-sair"),
  expandir: (v) => ipcRenderer.send("expandir", v),
  esconder: () => ipcRenderer.send("esconder"),
  aoMudarArea: ouvir("area"),
  aoMostrar: ouvir("mostrou"),
  aoSync: ouvir("sync-estado"),
  aoItemMercado: ouvir("mercado-item"),
  aoProgressoCompra: ouvir("compra-progresso"),
});
