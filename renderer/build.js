// Quimera: aba Build. Como você está agora: Sync com o PoB (automático a cada 10 min ou no botão),
// dano de cada habilidade com a variação desde o Sync anterior, defesas, resistências e avisos.
// Também importa a build de referência (link ou arquivos .build do jogo).
"use strict";

const Build = {
  linhaStat(rotulo, v, antes, opcoes = {}) {
    const l = el("div", "stat");
    l.append(el("span", "rot", rotulo));
    const val = el("span", "val", opcoes.formato ? opcoes.formato(v) : num(v));
    if (opcoes.classe) val.classList.add(opcoes.classe(v));
    l.append(val);
    if (antes != null && v != null && Math.round(v - antes) !== 0) {
      const d = v - antes;
      const bom = opcoes.menorMelhor ? d < 0 : d > 0;
      l.append(el("span", "delta " + (bom ? "sobe" : "cai"), sinal(d)));
    }
    return l;
  },

  desenhar() {
    const box = $("#build-corpo");
    box.innerHTML = "";
    Build.desenharInfo();
    const s = Q.sync;
    if (!s) {
      box.append(el("div", "aviso", Q.syncStatus === "erro"
        ? `O Sync falhou: ${Q.syncErro}`
        : "Ainda não fiz nenhum Sync. Clique em Sync agora (o PoB precisa estar instalado e logado uma vez na sua conta)."));
      return;
    }
    const a = Q.syncAnterior && Q.syncAnterior.personagem === s.personagem ? Q.syncAnterior : null;

    const cab = el("div", "cartao personagem");
    cab.append(el("div", "nome-boneco", `${s.personagem} · nível ${s.nivel}`));
    cab.append(el("div", "apagado", `${s.ascendencia || s.classe} · ${s.liga} · ato ${s.ato} (resistência ${s.penalidade}%)`));
    box.append(cab);

    // dano por habilidade
    const sk = el("div", "cartao");
    sk.append(el("h3", null, "Dano por habilidade"));
    const antes = {};
    for (const x of (a && a.skills) || []) antes[x.nome] = x.dps;
    const maior = Math.max(1, ...(s.skills || []).map((x) => x.dps || 0));
    for (const x of s.skills || []) {
      const l = el("div", "skill");
      l.append(el("span", "rot", x.nome));
      const barra = el("span", "barra-dps");
      const enc = el("i");
      enc.style.width = `${(100 * (x.dps || 0)) / maior}%`;
      barra.append(enc);
      l.append(barra, el("span", "val", num(x.dps)));
      if (antes[x.nome] != null && Math.round(x.dps - antes[x.nome]) !== 0) {
        const pct = antes[x.nome] ? (100 * (x.dps - antes[x.nome])) / antes[x.nome] : 0;
        l.append(el("span", "delta " + (pct > 0 ? "sobe" : "cai"), `${sinal(pct, 1)}%`));
      }
      sk.append(l);
    }
    box.append(sk);

    // métricas que jogador experiente olha (passe o mouse para a explicação)
    Build.metricas(box, s.stats || {}, (a && a.stats) || {});
    // pesquisa: o que é mais eficiente para você agora (IA + internet) x o que o guia pede
    box.append(Build.cartaoPesquisa());

    // defesas e recursos
    const st = s.stats || {};
    const sa = (a && a.stats) || {};
    const df = el("div", "cartao grade");
    df.append(el("h3", null, "Defesa e recursos"));
    df.append(Build.linhaStat("Vida", st.Life, sa.Life));
    df.append(Build.linhaStat("Energy Shield", st.EnergyShield, sa.EnergyShield));
    df.append(Build.linhaStat("Evasão", st.Evasion, sa.Evasion));
    df.append(Build.linhaStat("Armadura", st.Armour, sa.Armour));
    df.append(Build.linhaStat("Mana", st.Mana, sa.Mana));
    const spirit = st.SpiritUnreserved || 0; // o motor já soma o Spirit de missões
    df.append(Build.linhaStat(st.SpiritMissoes ? `Spirit livre (com +${st.SpiritMissoes} de missões)` : "Spirit livre", spirit, null, { classe: (v) => (v < 0 ? "ruim" : "bom") }));
    box.append(df);

    const rs = el("div", "cartao grade");
    rs.append(el("h3", null, `Resistências (já com a penalidade do ato ${s.ato})`));
    const corRes = (meta) => (v) => (v >= meta ? "bom" : v >= meta - 15 ? "aviso" : "ruim");
    const pct = (v) => `${num(v)}%`;
    rs.append(Build.linhaStat("Fogo", st.FireResist, sa.FireResist, { classe: corRes(75), formato: pct }));
    rs.append(Build.linhaStat("Gelo", st.ColdResist, sa.ColdResist, { classe: corRes(75), formato: pct }));
    rs.append(Build.linhaStat("Raio", st.LightningResist, sa.LightningResist, { classe: corRes(75), formato: pct }));
    rs.append(Build.linhaStat("Caos", st.ChaosResist, sa.ChaosResist, { classe: corRes(0), formato: pct }));
    box.append(rs);

    const at = el("div", "cartao grade");
    at.append(el("h3", null, "Atributos (tem / precisa)"));
    for (const [n, k] of [["Força", "Str"], ["Destreza", "Dex"], ["Inteligência", "Int"]]) {
      const req = st["Req" + k] || 0;
      at.append(Build.linhaStat(n, st[k], null, { formato: (v) => `${num(v)} / ${num(req)}`, classe: (v) => (v >= req ? "bom" : "ruim") }));
    }
    box.append(at);

    if (s.avisos && s.avisos.length) {
      const av = el("div", "cartao");
      av.append(el("h3", null, "Avisos do PoB"));
      const ul = el("ul", "checagem");
      for (const w of s.avisos) ul.append(el("li", "aviso", w.texto));
      av.append(ul);
      box.append(av);
    }

    // gemas, em grupos como no jogo
    const gm = el("details", "cartao");
    gm.append(el("summary", null, `Gemas (${(s.gemas || []).length} grupos · nível máximo agora: ${s.gemaNivelMax || "?"})`));
    for (const g of s.gemas || []) {
      const l = el("div", "grupo-gemas");
      for (const x of g.gemas || []) {
        const c = el("span", "gema" + (x.suporte ? " suporte" : "") + (!x.suporte && s.gemaNivelMax && x.nivel < s.gemaNivelMax ? " baixa" : ""), `${x.nome}${x.suporte ? "" : " " + x.nivel}`);
        l.append(c);
      }
      gm.append(l);
    }
    box.append(gm);

    const avisos = [];
    if ((st.FireResist || 0) < 75 || (st.ColdResist || 0) < 75 || (st.LightningResist || 0) < 75) avisos.push("Resistência elemental abaixo de 75%");
    if (spirit < 0) avisos.push("Spirit negativo: alguma aura está desligada");
    for (const [k] of [["Str"], ["Dex"], ["Int"]]) if ((st["Req" + k] || 0) > (st[k] || 0)) avisos.push(`Falta ${k} para usar um item ou gema`);
    definirAlertas("build", avisos);
  },

  metricas(box, st, sa) {
    const c = el("div", "cartao");
    c.append(el("h3", null, "Métricas de quem joga sério"));
    if (st.Speed == null) {
      c.append(el("div", "apagado", "Faça um Sync para medir (as métricas novas chegam no próximo Sync)."));
      return box.append(c);
    }
    const g = el("div", "metricas");
    const m = (rot, v, fmt, dica, antes, menorMelhor) => {
      const d = el("div", "m");
      d.title = dica;
      d.append(el("span", null, rot));
      const val = el("span", null, v == null ? "–" : fmt(v));
      if (antes != null && v != null && Math.abs(v - antes) > Math.abs(antes) * 0.01) {
        const bom = menorMelhor ? v < antes : v > antes;
        val.append(el("span", "delta " + (bom ? "sobe" : "cai"), ` ${v > antes ? "▲" : "▼"}`));
      }
      d.append(val);
      g.append(d);
    };
    const n0 = (v) => num(v);
    const p1 = (v) => `${num(v, 1)}%`;
    const golpe = st.Speed ? st.TotalDPS / st.Speed : null;
    const golpeAntes = sa.Speed ? sa.TotalDPS / sa.Speed : null;
    m("DPS (dano/segundo)", st.TotalDPS, n0, "Dano por segundo da habilidade principal contra um alvo. É o número que todo mundo compara.", sa.TotalDPS);
    m("DPS com ailments", st.CombinedDPS, n0, "DPS somando dano contínuo (queimadura, sangramento, veneno).", sa.CombinedDPS);
    m("Dano por golpe", golpe, n0, "Média de dano de cada tiro (DPS ÷ ataques por segundo). Importa para congelar e quebrar chefes.", golpeAntes);
    m("Ataques por segundo", st.Speed, (v) => num(v, 2), "Quantos tiros por segundo. Mais rápido = mais dano e mais limpeza de mapa.", sa.Speed);
    m("Chance de crítico", st.CritChance, p1, "Chance de cada golpe ser crítico.", sa.CritChance);
    m("Multiplicador crítico", st.CritMultiplier, (v) => `${num(v * 100)}%`, "Quanto o golpe crítico dá a mais.", sa.CritMultiplier);
    m("Chance de acertar", st.HitChance, p1, "Precisão: abaixo de ~90% você perde muito dano. Suba Accuracy.", sa.HitChance);
    m("Velocidade de movimento", st.EffectiveMovementSpeedMod, (v) => `${num((v - 1) * 100, 0)}%`, "Quanto anda mais rápido que o normal. No Hardcore, fugir rápido salva vida.", sa.EffectiveMovementSpeedMod);
    m("eHP (vida efetiva)", st.TotalEHP, n0, "Quanto dano você aguenta somando vida, ES, evasão e reduções. A métrica de defesa mais usada.", sa.TotalEHP);
    m("Maior golpe físico", st.PhysicalMaximumHitTaken, n0, "O maior golpe físico que você aguenta sem morrer. No Hardcore, compare com os golpes dos chefes.", sa.PhysicalMaximumHitTaken);
    m("Maior golpe elemental", Math.min(st.FireMaximumHitTaken || 0, st.ColdMaximumHitTaken || 0, st.LightningMaximumHitTaken || 0) || null, n0, "O menor entre fogo, gelo e raio: o maior golpe elemental que você aguenta.", Math.min(sa.FireMaximumHitTaken || 0, sa.ColdMaximumHitTaken || 0, sa.LightningMaximumHitTaken || 0) || null);
    m("Maior golpe de caos", st.ChaosMaximumHitTaken, n0, "Caos passa por cima do Energy Shield e não tem cap fácil: atenção do Ato 3 em diante.", sa.ChaosMaximumHitTaken);
    m("Regeneração de vida", st.LifeRegenRecovery, (v) => `${num(v, 1)}/s`, "Vida que volta sozinha por segundo.", sa.LifeRegenRecovery);
    m("Chance de evadir", st.EvadeChance, p1, "Chance de desviar de um ataque.", sa.EvadeChance);
    m("Sobra de resistência", Math.min(st.FireResistOverCap || 0, st.ColdResistOverCap || 0, st.LightningResistOverCap || 0), (v) => `${num(v)}%`, "Quanto passa de 75% (a menor das três). Sobra deixa trocar item sem perder o cap e aguenta maldição de mapa.", null);
    c.append(g);
    box.append(c);
  },

  pesquisa: null,

  cartaoPesquisa() {
    const c = el("div", "cartao");
    c.append(el("h3", null, "🔭 Qual a melhor opção para mim agora?"));
    c.append(el("div", "apagado", "A IA pesquisa na internet o que funciona melhor para a sua classe, nível e ponto do jogo, compara com o que o guia pede e mostra as evidências. Usa a IA de ⚙ Ajustes (pode levar alguns minutos)."));
    const linha = el("div", "linha-form");
    const foco = el("input");
    foco.type = "text";
    foco.placeholder = "Foco opcional (ex.: mais defesa, mais dano, chefe do ato)";
    const b = el("button", "botao", "Pesquisar");
    linha.append(foco, b);
    c.append(linha);
    const res = el("div");
    c.append(res);
    const mostrar = (p) => {
      res.innerHTML = "";
      if (!p) return;
      res.append(el("div", "apagado", `Pesquisa de ${new Date(p.quando).toLocaleString("pt-BR")} (você no nível ${p.nivel || "?"})${p.foco ? " · foco: " + p.foco : ""}`));
      const det = el("details");
      det.append(el("summary", null, "Ver a análise completa (evidências e fontes)"));
      det.append(textoIA(p.texto));
      res.append(det);
      if (p.compras && p.compras.length) {
        res.append(el("h4", null, "O que comprar primeiro"));
        res.append(el("div", "apagado", "A lista é a ideia da IA. O 🎯 valida de verdade: busca no trade e simula no PoB contra o que você usa, resistências incluídas."));
        for (const x of p.compras) res.append(Build.cartaoCompraPesquisa(x));
      }
    };
    // o Sync automático redesenha a aba: o estado da pesquisa fica em Build, não no botão
    b.onclick = async () => {
      Build.pesquisando = true;
      Build.erroPesquisa = null;
      Build.desenhar();
      const r = await window.quimera.pesquisaBuild(foco.value.trim());
      Build.pesquisando = false;
      if (r.uso) {
        Q.uso = r.uso;
        desenharUso();
      }
      if (!r.ok) Build.erroPesquisa = r.erro;
      else Build.pesquisa = r;
      Build.desenhar();
      toast(r.ok ? "Pesquisa pronta (aba Build)" : "A pesquisa falhou", r.ok ? "ok" : "erro");
    };
    if (Build.pesquisando) {
      b.disabled = true;
      b.textContent = "Pesquisando…";
      res.append(el("div", "apagado", "Pesquisando guias, poe.ninja e comunidade e comparando com o seu personagem… (pode fechar o painel, eu aviso)"));
    } else {
      if (Build.erroPesquisa) res.append(el("div", "aviso", `IA: ${Build.erroPesquisa}`));
      mostrar(Build.pesquisa);
    }
    return c;
  },

  cartaoCompraPesquisa(x) {
    const c = el("div", "cartao compra");
    c.append(el("div", "slot-compra", `${x.prioridade ? x.prioridade + ". " : ""}${NOME_SLOT[x.slot] || x.slot} · ${x.nome || ""}`));
    if (x.porque) c.append(el("div", "rb-porque", x.porque));
    const ul = el("ul", "mods");
    for (const m of x.mods || []) ul.append(el("li", null, m));
    c.append(ul);
    const acoes = el("div", "linha-form");
    const comprar = el("button", "botao pequeno", "🎯 Melhor opção no mercado");
    comprar.title = "Busco no trade, simulo cada um no PoB contra o que você usa (resistências e tudo) e mostro SÓ o melhor. Quem compra é você.";
    const resBox = el("div");
    comprar.onclick = async () => {
      comprar.disabled = true;
      resBox.innerHTML = "";
      const etapa = el("div", "apagado", "Procurando no trade…");
      resBox.append(etapa);
      Rebuild.progresso[x.slot] = (t) => (etapa.textContent = t);
      const r = await window.quimera.melhorItem({ slot: x.slot, base: "", mods: x.mods || [] });
      delete Rebuild.progresso[x.slot];
      comprar.disabled = false;
      resBox.innerHTML = "";
      if (!r.ok) {
        resBox.append(el("div", "aviso", r.erro));
        if (r.detalhe) resBox.append(el("div", "apagado", r.detalhe.slice(-300)));
        return;
      }
      if (!r.encontrado) return resBox.append(el("div", "aviso", r.motivo));
      resBox.append(Rebuild.cartaoMelhor(r));
    };
    const chave = `${x.slot}|${x.nome}`;
    const feito = Mercado.comprados.has(chave);
    const comprei = el("button", "botao secundario" + (feito ? " feito" : ""), feito ? "✔ Comprei" : "Comprei");
    comprei.onclick = () => {
      Mercado.comprados.add(chave);
      comprei.textContent = "✔ Comprei";
      comprei.classList.add("feito");
      toast("Boa! Equipe o item; vou fazer um Sync para atualizar a sua build.");
      setTimeout(() => window.quimera.syncAgora(), 1500);
    };
    acoes.append(comprar, comprei);
    c.append(acoes, resBox);
    return c;
  },

  desenharInfo() {
    const i = $("#sync-info");
    $("#btn-sync").disabled = Q.syncStatus === "carregando";
    $("#btn-sync").textContent = Q.syncStatus === "carregando" ? "⟳ Sincronizando…" : "⟳ Sync agora";
    $("#btn-sync").classList.toggle("girando", Q.syncStatus === "carregando");
    if (Q.syncStatus === "carregando") i.textContent = "lendo o personagem e calculando no PoB…";
    else if (Q.sync) i.textContent = `último ${haQuanto(Q.sync.quando)}${Q.config && Q.config.syncAutomatico ? " · automático a cada 10 min" : ""}`;
    else i.textContent = "";
    desenharSyncMini();

    const r = Q.referencia;
    const ri = $("#ref-info");
    ri.innerHTML = "";
    if (!r) ri.append("Nenhuma ainda. Importe a build do guia que você segue: ela vira a base da aba Rebuild e do Ctrl+F.");
    else {
      ri.append(el("b", null, r.autor ? `${r.autor}: ` : ""), `${r.nome} · ${r.fases.length} fase(s) · importada ${haQuanto(r.importadoEm)}`);
    }
  },

  async importar(alvos) {
    const res = $("#ref-resultado");
    res.innerHTML = "";
    res.append(el("div", "apagado", "Importando…"));
    const r = await window.quimera.importar(alvos);
    res.innerHTML = "";
    if (!r.ok) {
      res.append(el("div", "aviso", `Não deu para importar: ${r.erro}`));
      return;
    }
    Q.referencia = r.referencia || r;
    const ok = el("div", "sucesso");
    ok.append(el("b", null, "✔ Build importada"), el("br"), `${Q.referencia.nome}${Q.referencia.autor ? " · " + Q.referencia.autor : ""}`);
    const ul = el("ul");
    for (const f of Q.referencia.fases) ul.append(el("li", null, `${f.titulo}: nível ${f.nivelMin}–${f.nivelMax} · ${f.skills.length} habilidades · ${f.itens.length} itens · ${f.passivas.length} passivas`));
    ok.append(ul, el("div", "apagado", "Já estou fazendo um Sync para comparar você com ela (aba Rebuild)."));
    res.append(ok);
    toast("Build de referência importada");
    $("#ref-link").value = "";
    mudou("referencia");
  },

  iniciar() {
    window.quimera.pesquisaUltima().then((p) => {
      if (p) {
        Build.pesquisa = p;
        if (Q.sync) Build.desenhar();
      }
    });
    $("#btn-sync").onclick = () => window.quimera.syncAgora();
    $("#btn-importar").onclick = () => {
      const v = $("#ref-link").value.trim();
      if (!v) return toast("Cole um link do pobb.in ou um código do PoB.", "erro");
      Build.importar([v]);
    };
    $("#btn-importar-arquivos").onclick = async () => {
      const arqs = await window.quimera.escolherArquivosBuild();
      if (arqs.length) Build.importar(arqs);
    };
    aoMudar((oque) => {
      if (oque === "sync" || oque === "referencia" || oque === "config") Build.desenhar();
    });
    // o "há X min" envelhece sozinho
    setInterval(() => {
      if (Q.abaAtual === "build") Build.desenharInfo();
      else desenharSyncMini();
    }, 30000);
  },
};
