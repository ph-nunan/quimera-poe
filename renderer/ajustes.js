// Quimera: Ajustes (ícone de engrenagem). Conta do PoE / PoB, personagem, IA e limites.
// As chaves de IA são cifradas pelo Windows e nunca voltam para a tela.
"use strict";

const Ajustes = {
  campo(rotulo, entrada, ajuda) {
    const l = el("label", "campo");
    l.append(el("span", "rot", rotulo), entrada);
    if (ajuda) l.append(el("span", "ajuda", ajuda));
    return l;
  },

  input(valor, tipo = "text", ph = "") {
    const i = el("input");
    i.type = tipo;
    i.value = valor == null ? "" : valor;
    i.placeholder = ph;
    return i;
  },

  desenhar() {
    const c = Q.config;
    const box = $("#ajustes-corpo");
    box.innerHTML = "";
    if (!c) return;

    // ---- site de trade (opcional, igual ao Exiled Exchange)
    const tr = el("div", "cartao");
    tr.append(el("h3", null, "Site de trade da GGG"));
    tr.append(el("div", "apagado", "Opcional. Entrando na sua conta, o trade libera mais consultas por minuto e buscas mais completas (o Exiled Exchange faz igual). A senha você digita no site oficial; o Quimera só guarda o cookie de sessão."));
    const estado = el("div", "apagado", "verificando…");
    const bEntrar = el("button", "botao", "Entrar no site da GGG");
    const bSair = el("button", "botao secundario", "Sair");
    const pintar = (logado) => {
      estado.textContent = logado ? "✔ Conectado: o trade usa a sua sessão." : "Não conectado: o trade funciona, mas com menos consultas por minuto.";
      bSair.classList.toggle("oculto", !logado);
    };
    window.quimera.tradeLogado().then((r) => pintar(r.logado));
    bEntrar.onclick = async () => {
      bEntrar.disabled = true;
      const r = await window.quimera.tradeEntrar();
      bEntrar.disabled = false;
      if (r.ok) {
        pintar(r.logado);
        toast(r.logado ? "Conectado ao site da GGG" : "Login não concluído", r.logado ? "ok" : "erro");
      } else toast(r.erro, "erro");
    };
    bSair.onclick = async () => pintar((await window.quimera.tradeSair()).logado);
    const lt = el("div", "linha-form");
    lt.append(bEntrar, bSair);
    tr.append(estado, lt);
    box.append(tr);

    // ---- Path of Building / conta do PoE
    const pob = el("div", "cartao");
    pob.append(el("h3", null, "Path of Building e conta do PoE"));
    const iPob = Ajustes.input(c.pob);
    const iPy = Ajustes.input(c.python);
    const iCofre = Ajustes.input(c.cofreLogin, "text", "vazio = o Quimera guarda o próprio login");
    const iLiga = Ajustes.input(c.liga, "text", "vazio = a liga do seu personagem");
    const iSpirit = Ajustes.input(c.spiritMissoes, "number");
    const sel = el("select");
    sel.append(new Option("o mais recente da conta", ""));
    if (c.personagem) sel.append(new Option(c.personagem, c.personagem, true, true));
    const bListar = el("button", "botao secundario", "Buscar meus personagens");
    bListar.onclick = async () => {
      bListar.textContent = "Buscando…";
      const r = await window.quimera.listarPersonagens();
      bListar.textContent = "Buscar meus personagens";
      if (!r.ok) return toast(r.erro, "erro");
      sel.innerHTML = "";
      sel.append(new Option("o mais recente da conta", ""));
      for (const p of r.personagens || []) sel.append(new Option(`${p.nome} · ${p.classe} ${p.nivel} · ${p.liga}`, p.nome, false, p.nome === c.personagem));
    };
    const cbAuto = el("input");
    cbAuto.type = "checkbox";
    cbAuto.checked = !!c.syncAutomatico;
    pob.append(
      Ajustes.campo("Pasta do Path of Building (PoE 2)", iPob, "Onde o PoB está instalado. Ele precisa ter sido aberto e logado na sua conta uma vez."),
      Ajustes.campo("Python", iPy, "O motor usa Python 3.11+ com o pacote lupa (pip install lupa)."),
      Ajustes.campo("Personagem", sel),
      bListar,
      Ajustes.campo("Spirit de missões", iSpirit, "Spirit que o PoB não conta (ex.: King in the Mists +30, Ignagduk +30 → 60)."),
      Ajustes.campo("Liga do mercado", iLiga),
      Ajustes.campo("Arquivo de login (avançado)", iCofre, "Só se você já usa outra ferramenta com o mesmo login."),
    );
    const lAuto = el("label", "campo-linha");
    lAuto.append(cbAuto, " Sync automático a cada 10 minutos");
    pob.append(lAuto);
    box.append(pob);

    // ---- IA
    const ia = el("div", "cartao");
    ia.append(el("h3", null, "Inteligência artificial (Ao vivo)"));
    const prov = el("select");
    for (const [v, t] of [["claude-code", "Claude: meu plano (pelo Claude Code instalado)"], ["anthropic", "Claude: chave de API da Anthropic"], ["openai", "GPT: chave de API da OpenAI"]]) prov.append(new Option(t, v, false, v === c.ia.provedor));
    const mod = el("select");
    const modTexto = Ajustes.input(c.ia.provedor === "openai" ? c.ia.modelo : "", "text", "nome do modelo, ex.: o da OpenAI mais barato com imagem");
    const chave = Ajustes.input("", "password", "cole a chave aqui");
    const estadoChave = el("span", "ajuda");
    const limite = Ajustes.input(c.ia.limiteSemanalUSD, "number");
    const atualizaModelos = () => {
      const p = prov.value;
      mod.innerHTML = "";
      for (const m of Q.modelos[p] || []) mod.append(new Option(m.nome, m.id, false, m.id === c.ia.modelo));
      mod.parentElement.classList.toggle("oculto", p === "openai");
      modTexto.parentElement.classList.toggle("oculto", p !== "openai");
      chave.parentElement.classList.toggle("oculto", p === "claude-code");
      const tem = c.temChave && c.temChave[p];
      estadoChave.textContent = p === "claude-code" ? "" : tem ? "✔ chave guardada (cifrada). Cole outra para trocar." : "Nenhuma chave guardada ainda.";
    };
    ia.append(
      Ajustes.campo("Motor", prov, "Plano Claude: sem chave, usa o Claude Code logado no seu PC. Chave de API: você paga por uso."),
      Ajustes.campo("Modelo", mod, "Do mais barato ao melhor. Para ler a tela, o mais barato já costuma bastar."),
      Ajustes.campo("Modelo (OpenAI)", modTexto),
      Ajustes.campo("Chave de API", chave),
      estadoChave,
      Ajustes.campo("Limite semanal (US$)", limite, "Só para o anel do canto avisar quando chegar perto. Não bloqueia nada."),
    );
    prov.onchange = atualizaModelos;
    box.append(ia);
    atualizaModelos();

    // ---- salvar
    const acoes = el("div", "linha-form");
    const salvar = el("button", "botao", "Salvar ajustes");
    salvar.onclick = async () => {
      if (chave.value.trim()) Q.config = await window.quimera.gravarChave(prov.value, chave.value.trim());
      const nova = {
        pob: iPob.value.trim(),
        python: iPy.value.trim() || "python",
        cofreLogin: iCofre.value.trim(),
        liga: iLiga.value.trim(),
        personagem: sel.value,
        spiritMissoes: Number(iSpirit.value) || 0,
        syncAutomatico: cbAuto.checked,
        ia: {
          provedor: prov.value,
          modelo: prov.value === "openai" ? modTexto.value.trim() : mod.value,
          limiteSemanalUSD: Number(limite.value) || 0,
        },
      };
      Q.config = await window.quimera.gravarConfig(nova);
      await atualizarUso();
      toast("Ajustes salvos");
      mudou("config");
    };
    const testar = el("button", "botao secundario", "Testar com um Sync");
    testar.onclick = () => {
      window.quimera.syncAgora();
      trocarAba("build");
    };
    acoes.append(salvar, testar);
    box.append(acoes);
    box.append(el("div", "apagado", `Seus dados ficam só neste PC. Versão ${Q.versao || ""}.`));
  },

  iniciar() {
    aoMudar((oque) => {
      if (oque === "aba" && Q.abaAtual === "ajustes") Ajustes.desenhar();
    });
  },
};
