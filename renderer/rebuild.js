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
    // pendente = habilidade/suporte faltando, item vazio ou notável faltando (item "quase lá" não conta)
    const pend = r.skills.filter((x) => x.estado === "ruim" || (x.estado === "parcial" && x.suportes.some((sp) => !sp.tem))).length +
      r.itens.filter((x) => x.estado === "ruim").length + r.arvore.notaveis.length;
    const atrasado = s.nivel >= (f.nivelMin || 1) + 2 && pend > 0;

    const cab = el("div", "fase-cab");
    cab.append(el("span", "fase-titulo", `Nível ${f.nivelMin || "?"}${f.nivelMax && f.nivelMax < 100 ? "–" + f.nivelMax : "+"}: o que fazer agora`));
    cab.append(el("span", "fase-estado atual", "VOCÊ ESTÁ AQUI"));
    cab.append(el("span", pend ? "pend" : "bom", pend ? ` ${pend} pendente(s)` : " tudo feito"));
    box.append(cab);
    if (atrasado) box.append(el("div", "alerta", `⚠ Você já está no nível ${s.nivel} e ainda faltam ${pend} ponto(s) desta fase.`));
    box.append(el("div", "apagado", `Passe o mouse num item para ver o que você usa hoje. "Por quê" explica o motivo de cada coisa.`));

    // habilidades
    box.append(el("h4", null, "Habilidades e suportes"));
    const ordem = [...r.skills].sort((a, b) => (a.sk.desdeNivel || 0) - (b.sk.desdeNivel || 0));
    for (const x of ordem) {
      const tit = el("span");
      tit.append(el("b", null, x.sk.nome));
      if (x.sk.desdeNivel) tit.append(el("span", "nv", `nv ${x.sk.desdeNivel}`));
      if (!x.gema) tit.append(el("span", "falta", x.futuro ? " a partir do nível " + x.sk.desdeNivel : " você não tem"));
      else if (x.baixa) tit.append(el("span", "falta", ` gema nível ${x.gema.nivel} → suba para ${s.gemaNivelMax}`));
      const { l, corpo } = Rebuild.linha(x.estado, tit);
      if (x.sk.descricao) corpo.append(Rebuild.porque(`O que faz: ${x.sk.descricao}`));
      if (x.baixa) corpo.append(Rebuild.porque(`Por quê: gema de nível mais alto dá mais dano. Use um Uncut Skill Gem nível ${s.gemaNivelMax} ou troque pela gema nova.`));
      const chips = el("div", "chips");
      for (const sp of x.suportes) {
        const c = el("span", "chip " + (sp.tem ? "tem" : sp.temSolto ? "solto" : "falta"), sp.nome);
        const d = (x.sk.descSuportes || {})[sp.nome];
        c.title = (sp.tem ? "Já está no grupo certo" : sp.temSolto ? "Você tem, mas em outro grupo: mova para cá" : "Falta este suporte") + (d ? `\n\n${d}` : "");
        chips.append(c);
      }
      corpo.append(chips);
      const faltam = x.suportes.filter((sp) => !sp.tem);
      for (const sp of faltam) {
        const d = (x.sk.descSuportes || {})[sp.nome];
        corpo.append(Rebuild.porque(`Por que ${sp.nome}: ${d || "o guia usa este suporte aqui"}${sp.temSolto ? " (você já tem, só mova de grupo)" : ""}`));
      }
      box.append(l);
    }

    // itens
    box.append(el("h4", null, "Equipamento"));
    for (const x of r.itens) {
      const tit = el("span");
      tit.append(el("b", null, NOME_SLOT[x.it.slot] || x.it.slot), ` · ${x.it.base}`);
      if (x.it.desdeNivel > 1) tit.append(el("span", "nv", `nv ${x.it.desdeNivel}`));
      tit.append(el("span", x.estado === "bom" ? "ok" : "falta", ` ${x.texto}`));
      const dica = x.meu ? `Seu item agora:\n${x.meu.texto || x.meu.nome}` : "Nada equipado neste espaço.";
      const { l, corpo } = Rebuild.linha(x.estado, tit, dica);
      const mods = el("ul", "mods");
      for (const m of x.it.mods || []) {
        const li = el("li", x.falta && x.falta.includes(m) ? "falta" : "tem", m);
        if (x.falta && x.falta.includes(m)) li.append(el("span", "rb-motivo", ` ← ${Rebuild.motivoMod(m)}`));
        mods.append(li);
      }
      corpo.append(mods);
      if (x.estado !== "bom") {
        const acoes = el("div", "linha-form");
        const b = el("button", "botao pequeno", "🔎 Procurar no mercado");
        b.title = "Abre no navegador o trade com os mods principais deste item, no seu nível. Quem compra é você.";
        b.onclick = async () => {
          b.disabled = true;
          const res = await window.quimera.buscarReferencia({ slot: x.it.slot, base: x.it.base, mods: x.it.mods || [], faltam: x.falta || [] });
          b.disabled = false;
          if (!res.ok) toast(res.erro, "erro");
          else toast(`Abri a busca no navegador (${res.usados} mods no filtro).`);
        };
        acoes.append(b);
        corpo.append(acoes);
      }
      box.append(l);
    }

    // árvore
    const a = r.arvore;
    box.append(el("h4", null, `Árvore: ${a.tem} de ${a.total} pontos da referência`));
    const nos = (lista, estado, rotulo) => {
      const { l, corpo } = Rebuild.linha(estado, el("span", null, rotulo));
      for (const n of lista) {
        const d = el("div", "rb-no");
        d.append(el("span", "chip falta", n.nome));
        if (n.stats && n.stats.length) d.append(el("span", "rb-motivo", ` ${n.stats.join(" · ")}`));
        corpo.append(d);
      }
      box.append(l);
    };
    if (a.notaveis.length) nos(a.notaveis, "ruim", "Notáveis que faltam (o que cada um dá):");
    if (a.ascendencia.length) nos(a.ascendencia, "parcial", "Ascendência que falta:");
    if (a.comuns) box.append(el("div", "apagado", `+ ${a.comuns} ponto(s) pequeno(s) no caminho até eles.`));
    if (!a.notaveis.length && !a.ascendencia.length && !a.comuns) box.append(Rebuild.linha("bom", el("span", null, "Árvore igual à da referência nesta fase.")).l);
    return { box, atrasado, pend, estadoF };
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

  iniciar() {
    aoMudar((oque) => {
      if (oque === "sync" || oque === "referencia") Rebuild.desenhar();
      if (oque === "aba" && Q.abaAtual === "rebuild") Rebuild.desenhar();
    });
  },
};
