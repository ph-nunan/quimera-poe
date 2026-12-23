// Ponte segura entre a tela (renderer) e o processo principal.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("quimera", {
  estadoInicial: () => ipcRenderer.invoke("estado-inicial"),
  salvarProgresso: (dados) => ipcRenderer.invoke("salvar-progresso", dados),
  recarregarCampanha: () => ipcRenderer.invoke("recarregar-campanha"),
  expandir: (valor) => ipcRenderer.send("expandir", valor),
  esconder: () => ipcRenderer.send("esconder"),
  aoMudarArea: (fn) => ipcRenderer.on("area", (_e, a) => fn(a)),
  aoMostrar: (fn) => ipcRenderer.on("mostrou", (_e, s) => fn(s)),
});
