// IA do Quimera: manda um print + contexto e devolve o texto. Três jeitos de conectar:
//   claude-code  → usa o plano Claude da pessoa, pelo Claude Code instalado (comando `claude -p`)
//   anthropic    → chave de API da Anthropic
//   openai       → chave de API da OpenAI (GPT)
// Toda chamada é registrada em uso-ia.json para o medidor semanal.
const { spawn } = require("child_process");
const Anthropic = require("@anthropic-ai/sdk");
const config = require("./config");

// Preço por 1 milhão de tokens (entrada, saída) — tabela oficial da Anthropic
const PRECO = {
  "claude-fable-5-2": [8, 40],
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};
const MODELOS = {
  "claude-code": [
    { id: "claude-haiku-5-5", nome: "Haiku 5.5 (mais barato)" },
    { id: "claude-sonnet-5-5", nome: "Sonnet 5.5 (equilíbrio)" },
    { id: "claude-opus-5-5", nome: "Opus 5.5 (melhor resultado)" },
    { id: "claude-fable-5-2", nome: "Fable 5.2 (o mais capaz, mais caro)" },
  ],
  anthropic: [
    { id: "claude-haiku-5-5", nome: "Haiku 5.5 · $0,10 / $0,50 por milhão" },
    { id: "claude-sonnet-5-5", nome: "Sonnet 5.5 · $2 / $10 por milhão" },
    { id: "claude-opus-5-5", nome: "Opus 5.5 · $4 / $20 por milhão" },
    { id: "claude-fable-5-2", nome: "Fable 5.2 · $8 / $40 por milhão" },
  ],
  openai: [], // o nome do modelo é digitado em Ajustes (a lista da OpenAI muda muito)
};

function custo(modelo, entrada, saida) {
  const p = PRECO[modelo];
  if (!p) return null;
  return (entrada * p[0] + saida * p[1]) / 1e6;
}

function registrarUso(reg) {
  const uso = config.lerJson("uso-ia.json", []);
  uso.push({ t: Date.now(), ...reg });
  // guarda só os últimos 60 dias
  const corte = Date.now() - 60 * 24 * 3600 * 1000;
  config.gravarJson("uso-ia.json", uso.filter((u) => u.t > corte));
}

function inicioDaSemana() {
  const d = new Date();
  const dia = (d.getDay() + 6) % 7; // segunda = 0
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - dia);
  return d.getTime();
}

function resumoUso() {
  const c = config.ler();
  const desde = inicioDaSemana();
  const semana = config.lerJson("uso-ia.json", []).filter((u) => u.t >= desde);
  const usd = semana.reduce((a, u) => a + (u.usd || 0), 0);
  const tokens = semana.reduce((a, u) => a + (u.entrada || 0) + (u.saida || 0), 0);
  return {
    chamadas: semana.length,
    usd,
    tokens,
    limiteUSD: c.ia.limiteSemanalUSD,
    pct: c.ia.limiteSemanalUSD ? Math.min(100, (100 * usd) / c.ia.limiteSemanalUSD) : 0,
    provedor: c.ia.provedor,
    modelo: c.ia.modelo,
    semCusto: semana.some((u) => u.usd == null),
  };
}

// ---------- provedores ----------
async function viaAnthropic(modelo, sistema, texto, imagemB64, web) {
  const chave = config.lerChave("anthropic");
  if (!chave) throw new Error("Coloque sua chave da Anthropic em Ajustes.");
  const client = new Anthropic({ apiKey: chave });
  const content = [];
  if (imagemB64) content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: imagemB64 } });
  content.push({ type: "text", text: texto });
  const pedido = {
    model: modelo,
    max_tokens: 16000,
    system: sistema,
    output_config: { effort: modelo === "claude-haiku-5-5" ? "low" : "medium" },
    messages: [{ role: "user", content }],
  };
  // pesquisa na internet (busca do próprio servidor da Anthropic)
  if (web) pedido.tools = [{ type: "web_search_20260318", name: "web_search", max_uses: 5 }];
  // Opus/Sonnet/Fable: se o modelo recusar por engano, a própria API tenta outro modelo
  const comFallback = /opus|sonnet|fable/.test(modelo);
  const chamar = (p) => (comFallback
    ? client.beta.messages.stream({ ...p, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }).finalMessage()
    : client.messages.stream(p).finalMessage());
  let resp = await chamar(pedido);
  let entrada = 0;
  let saidaTok = 0;
  const somar = (r) => {
    const u = r.usage || {};
    entrada += (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
    saidaTok += u.output_tokens || 0;
  };
  somar(resp);
  // a busca longa pode pausar o turno: continua de onde parou (até 3 vezes)
  for (let i = 0; i < 3 && resp.stop_reason === "pause_turn"; i++) {
    pedido.messages = [...pedido.messages, { role: "assistant", content: resp.content }];
    resp = await chamar(pedido);
    somar(resp);
  }
  if (resp.stop_reason === "refusal") throw new Error("A IA recusou este pedido.");
  const saida = resp.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return { texto: saida, entrada, saida: saidaTok, usd: custo(resp.model || modelo, entrada, saidaTok) };
}

async function viaOpenAI(modelo, sistema, texto, imagemB64) {
  const chave = config.lerChave("openai");
  if (!chave) throw new Error("Coloque sua chave da OpenAI em Ajustes.");
  if (!modelo) throw new Error("Escreva o nome do modelo GPT em Ajustes.");
  const content = [{ type: "text", text: texto }];
  if (imagemB64) content.push({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${imagemB64}` } });
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: modelo, messages: [{ role: "system", content: sistema }, { role: "user", content }] }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error((d.error && d.error.message) || `OpenAI respondeu ${r.status}`);
  const u = d.usage || {};
  return { texto: d.choices[0].message.content, entrada: u.prompt_tokens || 0, saida: u.completion_tokens || 0, usd: null };
}

function viaClaudeCode(modelo, sistema, texto, arquivoImagem, web, limiteMs = 240000) {
  return new Promise((resolve, reject) => {
    const prompt = `${sistema}\n\n${texto}` + (arquivoImagem ? `\n\nO print da tela do jogador está em: ${arquivoImagem} (leia a imagem).` : "");
    // o pedido vai pela entrada padrão: no Windows, texto longo como argumento quebra no shell
    const args = ["-p", "--model", modelo, "--output-format", "json", "--allowedTools", web ? "Read,WebSearch,WebFetch" : "Read"];
    let out = "";
    let err = "";
    const filho = spawn("claude", args, { shell: true, windowsHide: true });
    const relogio = setTimeout(() => {
      filho.kill();
      reject(new Error("O Claude Code demorou demais."));
    }, limiteMs);
    filho.stdin.write(prompt);
    filho.stdin.end();
    filho.stdout.on("data", (d) => (out += d));
    filho.stderr.on("data", (d) => (err += d));
    filho.on("error", () => reject(new Error("Não achei o Claude Code. Instale com: npm install -g @anthropic-ai/claude-code e faça login.")));
    filho.on("close", () => {
      clearTimeout(relogio);
      try {
        const d = JSON.parse(out);
        if (d.is_error) return reject(new Error(d.result || "O Claude Code devolveu erro."));
        const u = d.usage || {};
        const entrada = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
        // no plano, total_cost_usd é o valor equivalente em API: serve de régua de consumo
        resolve({ texto: d.result, entrada, saida: u.output_tokens || 0, usd: d.total_cost_usd ?? custo(modelo, entrada, u.output_tokens || 0) });
      } catch {
        reject(new Error("Resposta estranha do Claude Code: " + (err || out).slice(0, 300)));
      }
    });
  });
}

async function perguntar({ sistema, texto, imagemB64, arquivoImagem, web = false, limiteMs }) {
  const c = config.ler();
  const { provedor, modelo } = c.ia;
  const inicio = Date.now();
  let r;
  if (provedor === "anthropic") r = await viaAnthropic(modelo, sistema, texto, imagemB64, web);
  else if (provedor === "openai") r = await viaOpenAI(c.ia.modeloOpenAI || modelo, sistema, texto, imagemB64);
  else r = await viaClaudeCode(modelo, sistema, texto, arquivoImagem, web, limiteMs);
  registrarUso({ provedor, modelo: provedor === "openai" ? c.ia.modeloOpenAI : modelo, entrada: r.entrada, saida: r.saida, usd: r.usd, ms: Date.now() - inicio });
  return r;
}

module.exports = { perguntar, resumoUso, MODELOS };
