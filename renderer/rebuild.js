// Quimera: aba Rebuild. Cada fase da build de referência vira um marco por nível
// ("Nível 22: o que fazer"): habilidades, suportes, nível das gemas, itens e árvore.
// O que você já tem igual ou melhor ganha ✔. Passou do nível do marco sem fazer → alerta.
"use strict";

const NOME_SLOT = {
  "Weapon 1": "Arma", "Weapon 2": "Aljava / mão esquerda", "Weapon 1 Swap": "Arma (troca)", "Weapon 2 Swap": "Mão esquerda (troca)",
  Helmet: "Elmo", "Body Armour": "Peitoral", Gloves: "Luvas", Boots: "Botas", Belt: "Cinto", Amulet: "Amuleto",
  "Ring 1": "Anel 1", "Ring 2": "Anel 2", "Flask 1": "Frasco 1", "Flask 2": "Frasco 2", "Charm 1": "Charm 1", "Charm 2": "Charm 2", "Charm 3": "Charm 3",
};
const ICONE = { bom: "✔", parcial: "◐", ruim: "✗", futuro: "·" };

const Rebuild = {
  nomes(s) {
    return (s || "").toLowerCase().replace(/\s+/g, " ").trim();
  },

  // um mod da referência ("85% increased Physical Damage") está no seu item com valor igual ou maior?
  temMod(modRef, texto) {
    const nums = (modRef.match(/\d+(?:\.\d+)?/g) || []).map(Number);
    const molde = modRef.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\d+(?:\\\.\d+)?/g, "(\\d+(?:\\.\\d+)?)");
    const m = new RegExp(molde, "i").exec(texto || "");
    if (!m) return false;
    const meus = m.slice(1).map(Number);
    return nums.every((n, i) => meus[i] == null || meus[i] >= n * 0.9); // 10% de folga: rolagem diferente
  },

  compararItem(ref, itens) {
    const alvo = ref.slot && ref.slot.startsWith("Ring") ? itens.filter((i) => i.slot.startsWith("Ring")) : itens.filter((i) => i.slot === ref.slot);
    if (!alvo.length) return { estado: "ruim", texto: "nada equipado aí", meu: null };
    let melhor = null;
    for (const meu of alvo) {
      const cobre = (ref.mods || []).filter((m) => Rebuild.temMod(m, meu.texto));
      const mesmaBase = Rebuild.nomes(meu.base) === Rebuild.nomes(ref.base) || Rebuild.nomes(meu.nome).includes(Rebuild.nomes(ref.base));
      const pont = cobre.length + (mesmaBase ? 0.5 : 0);
      if (!melhor || pont > melhor.pont) melhor = { pont, cobre, meu, mesmaBase };
    }
    const total = (ref.mods || []).length;
    const falta = (ref.mods || []).filter((m) => !melhor.cobre.includes(m));
    let estado;
    if (total === 0) estado = melhor.mesmaBase ? "bom" : "parcial";
    else if (falta.length === 0) estado = "bom";
    else if (melhor.cobre.length) estado = "parcial";
    else estado = "ruim";
    return { estado, falta, meu: melhor.meu, texto: estado === "bom" ? "seu item já é igual ou melhor" : `${melhor.cobre.length} de ${total} mods` };
  },

  avaliarFase(f) {
    const s = Q.sync;
    const nivel = s.nivel;
    const grupos = s.gemas || [];
    const todas = new Set();
    for (const g of grupos) for (const x of g.gemas || []) todas.add(Rebuild.nomes(x.nome));
    const linhas = { skills: [], itens: [], arvore: null };

    for (const sk of f.skills || []) {
      const futuro = sk.desdeNivel && sk.desdeNivel > nivel;
      const grupo = grupos.find((g) => (g.gemas || []).some((x) => !x.suporte && Rebuild.nomes(x.nome) === Rebuild.nomes(sk.nome)));
      const gema = grupo && grupo.gemas.find((x) => Rebuild.nomes(x.nome) === Rebuild.nomes(sk.nome));
      const doGrupo = new Set(((grupo && grupo.gemas) || []).map((x) => Rebuild.nomes(x.nome)));
      const suportes = (sk.suportes || []).map((n) => ({ nome: n, tem: doGrupo.has(Rebuild.nomes(n)), temSolto: todas.has(Rebuild.nomes(n)) }));
      const faltaSup = suportes.filter((x) => !x.tem).length;
      const baixa = gema && s.gemaNivelMax && gema.nivel < s.gemaNivelMax;
      let estado = !gema ? "ruim" : faltaSup || baixa ? "parcial" : "bom";
      if (futuro && estado !== "bom") estado = "futuro";
      linhas.skills.push({ sk, gema, suportes, estado, baixa, futuro });
    }

    for (const it of f.itens || []) {
      const futuro = it.desdeNivel && it.desdeNivel > nivel;
      const c = Rebuild.compararItem(it, s.itens || []);
      linhas.itens.push({ it, ...c, estado: futuro && c.estado !== "bom" ? "futuro" : c.estado, futuro });
    }

    const meus = new Set((s.arvore || []).map((n) => n.id));
    const refs = f.passivas || [];
    const falta = refs.filter((n) => !meus.has(n.id));
    linhas.arvore = {
      total: refs.length,
      tem: refs.length - falta.length,
      notaveis: falta.filter((n) => n.notavel && !n.ascendencia),
      ascendencia: falta.filter((n) => n.ascendencia),
      comuns: falta.filter((n) => !n.notavel && !n.ascendencia).length,
    };
    return linhas;
  },

  estadoFase(f, nivel) {
    const min = f.nivelMin || 1;
    const max = f.nivelMax || 100;
    if (nivel < min) return "futuro";
    if (nivel > max) return "passado";
    return "atual";
  },

  linha(estado, titulo, dica) {
    const l = el("div", "rb-linha " + estado);
    l.append(el("span", "rb-icone", ICONE[estado] || "·"));
    const corpo = el("div", "rb-corpo");
    corpo.append(titulo);
    l.append(corpo);
    if (dica) l.title = dica;
    return { l, corpo };
  },

  // por que o guia pede este mod: explicação curta pelo tipo do mod
  motivoMod(m) {
    const t = m.toLowerCase();
    if (/maximum life|to life/.test(t)) return "vida: o que segura golpe grande no Hardcore";
    if (/resistance/.test(t)) return /chaos/.test(t) ? "resistência a caos: dano de veneno e caos (chefes do Ato 3 em diante)" : "resistência: precisa ficar em 75% para não morrer de dano elemental";
    if (/energy shield/.test(t)) return "Energy Shield: vida extra que recarrega";
    if (/evasion/.test(t)) return "evasão: chance de desviar de ataques";
    if (/armour/.test(t)) return "armadura: reduz dano físico";
    if (/movement speed/.test(t)) return "velocidade: anda mais rápido e foge de golpe";
    if (/attack speed/.test(t)) return "velocidade de ataque: mais tiros por segundo = mais dano";
    if (/critical/.test(t)) return "crítico: a build escala dano com golpe crítico";
    if (/projectile|arrow|bow/.test(t)) return "dano de projétil / arco: dano direto da sua habilidade";
    if (/cold|freeze|chill/.test(t)) return "gelo: o tipo de dano da sua build (Ice Shot)";
    if (/elemental damage|adds .* damage|physical damage|damage/.test(t)) return "dano: aumenta o dano da habilidade principal";
    if (/accuracy/.test(t)) return "precisão: sem ela os tiros erram";
    if (/dexterity|strength|intelligence|attributes/.test(t)) return "atributo: libera gema e item que exigem esse valor";
    if (/spirit/.test(t)) return "Spirit: paga as auras e buffs ligados";
    if (/mana/.test(t)) return "mana: para não ficar sem usar a habilidade";
    if (/flask|charm/.test(t)) return "frasco/charm: cura e proteção extra";
    return "o guia usa este mod nesta fase";
  },

  porque(texto) {
    return el("div", "rb-porque", texto);
  },

  // subtópico que fecha: aberto só quando tem pendência
  secao(titulo, aberta) {
    const d = el("details", "rb-sec");
    d.open = !!aberta;
    d.append(el("summary", null, titulo));
    return d;
  },

  // fase que não é a sua: só o cabeçalho, sem abrir (passada = concluída, futura = trancada)
  fechada(f, estadoF) {
    const box = el("div", "cartao fase travada " + estadoF);
    const linha = el("div", "fase-cab");
    linha.append(el("span", "fase-titulo", `Nível ${f.nivelMin || "?"}${f.nivelMax && f.nivelMax < 100 ? "–" + f.nivelMax : "+"}`));
    linha.append(el("span", "fase-estado " + estadoF, estadoF === "passado" ? "✔ concluída" : `🔒 abre no nível ${f.nivelMin}`));
    box.append(linha);
    box.title = estadoF === "passado" ? "Você já passou desta fase: a build muda conforme o nível, então ela conta como feita." : "Esta fase abre quando você chegar no nível dela.";
    return { box, atrasado: false, pend: 0, estadoF };
  },

  desenharFase(f, idx) {
    const s = Q.sync;
    const estadoF = Rebuild.estadoFase(f, s.nivel);
    if (estadoF !== "atual") return Rebuild.fechada(f, estadoF);
    const box = el("div", "cartao fase atual");
    const r = Rebuild.avaliarFase(f);
    const pend = r.skills.filter((x) => x.estado === "ruim" || (x.estado === "parcial" && x.suportes.some((sp) => !sp.tem))).length +
      r.itens.filter((x) => x.estado === "ruim").length + r.arvore.notaveis.length;
    const atrasado = s.nivel >= (f.nivelMin || 1) + 2 && pend > 0;

    const cab = el("div", "fase-cab");
    cab.append(el("span", "fase-titulo", `Nível ${f.nivelMin || "?"}${f.nivelMax && f.nivelMax < 100 ? "–" + f.nivelMax : "+"}`));
    cab.append(el("span", "fase-estado atual", "VOCÊ ESTÁ AQUI"));
    cab.append(el("span", pend ? "pend" : "bom", pend ? ` ${pend} pendente(s)` : " tudo feito"));
    box.append(cab);
    if (atrasado) box.append(el("div", "alerta", `⚠ Nível ${s.nivel} e ainda faltam ${pend} ponto(s) desta fase.`));
    box.append(el("div", "apagado", "Resumido de propósito: passe o mouse em qualquer coisa para ver o detalhe e o porquê."));

    // ---- habilidades: uma linha cada; detalhe no mouse
    const pendS = r.skills.filter((x) => x.estado !== "bom");
    const okS = r.skills.filter((x) => x.estado === "bom");
    const secS = Rebuild.secao(`Habilidades · ${okS.length} de ${r.skills.length} ok`, pendS.length > 0);
    box.append(secS);
    const ordem = [...pendS, ...okS].sort((a, b) => (a.estado === "bom") - (b.estado === "bom"));
    for (const x of ordem) {
      const tit = el("span");
      tit.append(el("b", null, x.sk.nome));
      if (!x.gema) tit.append(el("span", "falta", x.futuro ? ` nv ${x.sk.desdeNivel}` : " você não tem"));
      else if (x.baixa) tit.append(el("span", "falta", ` nível ${x.gema.nivel} → ${s.gemaNivelMax}`));
      const dica = [x.sk.descricao, x.baixa ? `Suba a gema com um Uncut Skill Gem nível ${s.gemaNivelMax}.` : null].filter(Boolean).join("\n");
      const { l, corpo } = Rebuild.linha(x.estado, tit, dica);
      const chips = el("div", "chips");
      for (const sp of x.suportes) {
        const c = el("span", "chip " + (sp.tem ? "tem" : sp.temSolto ? "solto" : "falta"), sp.nome);
        const d = (x.sk.descSuportes || {})[sp.nome];
        c.title = (sp.tem ? "Já está no grupo certo." : sp.temSolto ? "Você tem, mas em OUTRO grupo: mova para cá." : "Falta este suporte.") + (d ? `\n\n${d}` : "");
        chips.append(c);
      }
      corpo.append(chips);
      secS.append(l);
    }

    // ---- equipamento: uma linha + botão "melhor opção" (busca e simula, mostra UM item)
    const pendI = r.itens.filter((x) => x.estado !== "bom");
    const secI = Rebuild.secao(`Equipamento · ${r.itens.length - pendI.length} de ${r.itens.length} ok`, pendI.length > 0);
    box.append(secI);
    for (const x of [...pendI, ...r.itens.filter((i) => i.estado === "bom")]) {
      const tit = el("span");
      tit.append(el("b", null, NOME_SLOT[x.it.slot] || x.it.slot), ` · ${x.it.base}`);
      tit.append(el("span", x.estado === "bom" ? "ok" : "falta", x.estado === "bom" ? " ✔ o seu já é igual ou melhor" : ` ${x.texto}`));
      const dicaMods = (x.it.mods || []).map((m) => `${x.falta && x.falta.includes(m) ? "✗" : "✔"} ${m} — ${Rebuild.motivoMod(m)}`).join("\n");
      const dica = `O guia pede:\n${dicaMods}\n\nSeu item agora:\n${x.meu ? x.meu.texto || x.meu.nome : "nada equipado"}`;
      const { l, corpo } = Rebuild.linha(x.estado, tit, dica);
      if (x.estado !== "bom") {
        const acoes = el("div", "linha-form");
        const btn = el("button", "botao pequeno", "🎯 Melhor opção no mercado");
        btn.title = "Busco no trade, simulo cada um no PoB contra o que você usa e mostro SÓ o melhor. Quem compra é você.";
        const resBox = el("div");
        btn.onclick = async () => {
          btn.disabled = true;
          resBox.innerHTML = "";
          const etapa = el("div", "apagado", "Procurando no trade…");
          resBox.append(etapa);
          Rebuild.progresso[x.it.slot] = (t) => (etapa.textContent = t);
          const res = await window.quimera.melhorItem({ slot: x.it.slot, base: x.it.base, mods: x.it.mods || [] });
          delete Rebuild.progresso[x.it.slot];
          btn.disabled = false;
          resBox.innerHTML = "";
          if (!res.ok) {
            resBox.append(el("div", "aviso", res.erro));
            if (res.detalhe) resBox.append(el("div", "apagado", res.detalhe.slice(-300)));
            return;
          }
          if (!res.encontrado) return resBox.append(el("div", "aviso", res.motivo));
          resBox.append(Rebuild.cartaoMelhor(res));
        };
        acoes.append(btn);
        corpo.append(acoes, resBox);
      }
      secI.append(l);
    }

    // ---- árvore: chips com o efeito no mouse
    const a = r.arvore;
    const pendA = a.notaveis.length + a.ascendencia.length + (a.comuns || 0);
    const secA = Rebuild.secao(`Árvore · ${a.tem} de ${a.total} pontos`, pendA > 0);
    box.append(secA);
    const grupoNos = (lista, estado, rotulo) => {
      const { l, corpo } = Rebuild.linha(estado, el("span", null, rotulo));
      const chips = el("div", "chips");
      for (const n of lista) {
        const c = el("span", "chip falta", n.nome);
        if (n.stats && n.stats.length) c.title = n.stats.join("\n");
        chips.append(c);
      }
      corpo.append(chips);
      secA.append(l);
    };
    if (a.notaveis.length) grupoNos(a.notaveis, "ruim", "Notáveis que faltam:");
    if (a.ascendencia.length) grupoNos(a.ascendencia, "parcial", "Ascendência que falta:");
    if (a.comuns) secA.append(el("div", "apagado", `+ ${a.comuns} ponto(s) pequeno(s) no caminho.`));
    if (!a.notaveis.length && !a.ascendencia.length && !a.comuns) secA.append(Rebuild.linha("bom", el("span", null, "Árvore igual à da referência.")).l);
    return { box, atrasado, pend, estadoF };
  },

  // o único item que vale: comparação com o seu + Comprar/Comprei
  cartaoMelhor(res) {
    const x = res.item;
    const c = el("div", "cartao compra");
    c.append(el("div", "slot-compra", "O único que vale: validado no PoB contra o seu item"));
    const ev = el("ul", "mods evidencia");
    ev.append(el("li", null, `${res.total} à venda no trade com os filtros do guia; simulei os ${res.simulados} mais baratos no PoB, um a um, contra o que você usa agora.`));
    ev.append(el("li", null, "Conta TUDO que entra e sai: só mostro o que melhora sem derrubar resistência abaixo de 75%."));
    if (res.orcamentoEx) ev.append(el("li", null, `Só itens até ${res.orcamentoEx} exaltados — o que está na sua sacolinha 💰.`));
    c.append(ev);
    c.append(Mercado.cartaoListagem(x));
    c.append(Mercado.deltas(x));
    const acoes = el("div", "linha-form");
    const comprar = botaoLink("Comprar", x.link, "botao");
    comprar.title = "Abre no navegador a busca SÓ deste item.";
    const comprei = el("button", "botao secundario", "Comprei");
    comprei.onclick = () => {
      comprei.textContent = "✔ Comprei";
      comprei.classList.add("feito");
      toast("Boa! Equipe o item; vou fazer um Sync para atualizar tudo.");
      setTimeout(() => window.quimera.syncAgora(), 1500);
    };
    acoes.append(comprar, comprei);
    if (res.linkLista) acoes.append(botaoLink("Ver todos no site", res.linkLista, "botao secundario pequeno"));
    c.append(acoes);
    return c;
  },

  desenhar() {
    const box = $("#rebuild-corpo");
    box.innerHTML = "";
    const r = Q.referencia;
    if (!r) {
      box.append(el("div", "aviso", "Importe a build que você segue na aba Build (link do pobb.in, código do PoB ou os arquivos .build do jogo). Aqui aparecem os marcos de cada nível."));
      return definirAlertas("rebuild", []);
    }
    if (!Q.sync) {
      box.append(el("div", "aviso", "Faça um Sync na aba Build para eu comparar você com a referência."));
      return definirAlertas("rebuild", []);
    }
    const cab = el("div", "cartao");
    cab.append(el("div", "nome-boneco", r.nome));
    cab.append(el("div", "apagado", `${r.autor ? r.autor + " · " : ""}${r.origem} · você: nível ${Q.sync.nivel}`));
    if (r.link) cab.append(botaoLink("Abrir o guia", r.link, "botao secundario"));
    box.append(cab);
    const alertas = [];
    r.fases.forEach((f, i) => {
      const d = Rebuild.desenharFase(f, i);
      box.append(d.box);
      if (d.atrasado) alertas.push(`Nível ${f.nivelMin}: ${d.pend} ponto(s) da fase atual ainda não feitos`);
    });
    definirAlertas("rebuild", alertas);
    if (Q.abaAtual === "rebuild") {
      const atual = box.querySelector(".fase.atual");
      if (atual) requestAnimationFrame(() => atual.scrollIntoView({ block: "start" }));
    }
  },

  progresso: {},

  iniciar() {
    window.quimera.aoProgressoMelhor((p) => {
      const fn = Rebuild.progresso[p.slot];
      if (fn) fn(p.etapa);
    });
    aoMudar((oque) => {
      if (oque === "sync" || oque === "referencia") Rebuild.desenhar();
      if (oque === "aba" && Q.abaAtual === "rebuild") Rebuild.desenhar();
    });
  },
};
