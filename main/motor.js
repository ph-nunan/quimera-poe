// Roda o motor Python (PoB sem janela) e devolve o JSON da resposta.
// Uma chamada por vez: o PoB é pesado e o login da GGG não gosta de pedidos em paralelo.
const { app } = require("electron");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const config = require("./config");

// No .exe, o motor vai como "extraResources" (fora do pacote, para o Python conseguir ler)
const PASTA_MOTOR = app.isPackaged ? path.join(process.resourcesPath, "motor") : path.join(config.RAIZ, "motor");

let fila = Promise.resolve();

function rodar(args, { timeoutMs = 300000 } = {}) {
  const tarefa = fila.then(() => executar(args, timeoutMs));
  fila = tarefa.catch(() => {});
  return tarefa;
}

function executar(args, timeoutMs) {
  const c = config.ler();
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      QUIMERA_POB: c.pob,
      QUIMERA_SPIRIT_EXTRA: String(c.spiritMissoes || 0),
      QUIMERA_DADOS: config.PASTA,
      PYTHONIOENCODING: "utf-8",
    };
    if (c.cofreLogin) env.QUIMERA_COFRE = c.cofreLogin;
    let saida = "";
    let erro = "";
    let filho;
    try {
      filho = spawn(c.python, [path.join(PASTA_MOTOR, "motor.py"), ...args], { env, windowsHide: true });
    } catch (e) {
      return resolve({ ok: false, codigo: "PYTHON", erro: `Não consegui abrir o Python (${c.python}): ${e.message}` });
    }
    const relogio = setTimeout(() => {
      filho.kill();
      resolve(falha({ ok: false, codigo: "TEMPO", erro: `O motor demorou mais de ${Math.round(timeoutMs / 60000)} min e foi parado.` }));
    }, timeoutMs);
    // toda falha fica registrada em dados/motor-erro.log (para descobrir o motivo de verdade)
    const falha = (r) => {
      try {
        fs.appendFileSync(config.arq("motor-erro.log"),
          `\n[${new Date().toLocaleString("pt-BR")}] ${args.join(" ")}\n${r.erro}\n${(erro || "").slice(-1500)}\n`);
      } catch {}
      return r;
    };
    filho.stdout.on("data", (d) => (saida += d.toString("utf-8")));
    filho.stderr.on("data", (d) => (erro += d.toString("utf-8")));
    filho.on("error", (e) => {
      clearTimeout(relogio);
      resolve(falha({ ok: false, codigo: "PYTHON", erro: `Python não encontrado (${c.python}). Instale o Python 3.11+ e "pip install lupa", ou ajuste o caminho em Ajustes. (${e.message})` }));
    });
    filho.on("close", () => {
      clearTimeout(relogio);
      const linha = saida.trim().split("\n").pop();
      try {
        resolve(JSON.parse(linha));
      } catch {
        const dica = /No module named 'lupa'/.test(erro) ? ' Falta o pacote "lupa": rode  pip install lupa' : "";
        const fim = (erro || saida || "").trim().split("\n").filter(Boolean).pop() || "sem saída nenhuma";
        resolve(falha({ ok: false, codigo: "MOTOR", erro: `O motor não respondeu direito (${fim.slice(-220)}).` + dica, detalhe: erro.slice(-800) }));
      }
    });
  });
}

// Arquivo temporário para passar textos/JSON grandes ao motor
function temporario(nome, conteudo) {
  const p = config.arq(nome);
  fs.writeFileSync(p, typeof conteudo === "string" ? conteudo : JSON.stringify(conteudo), "utf-8");
  return p;
}

module.exports = { rodar, temporario, PASTA_MOTOR };
