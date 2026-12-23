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

  desenharFase(f, idx) {
    const s = Q.sync;
    const estadoF = Rebuild.estadoFase(f, s.nivel);
    const box = el("details", "cartao fase " + estadoF);
    box.open = estadoF === "atual";
    const r = Rebuild.avaliarFase(f);
    // pendente = habilidade/suporte faltando, item vazio ou notável faltando (item "quase lá" não conta)
    const pend = r.skills.filter((x) => x.estado === "ruim" || (x.estado === "parcial" && x.suportes.some((sp) => !sp.tem))).length +
      r.itens.filter((x) => x.estado === "ruim").length + (estadoF === "futuro" ? 0 : r.arvore.notaveis.length);
    const atrasado = estadoF === "atual" && s.nivel >= (f.nivelMin || 1) + 2 && pend > 0;

    const sum = el("summary");
    sum.append(el("span", "fase-titulo", `Nível ${f.nivelMin || "?"}${f.nivelMax && f.nivelMax < 100 ? "–" + f.nivelMax : "+"}: o que fazer`));
    sum.append(el("span", "fase-estado " + estadoF, { atual: "VOCÊ ESTÁ AQUI", passado: "já passou", futuro: "em breve" }[estadoF]));
    if (estadoF !== "futuro") sum.append(el("span", pend ? "pend" : "bom", pend ? ` ${pend} pendente(s)` : " tudo feito"));
    box.append(sum);
    if (atrasado) box.append(el("div", "alerta", `⚠ Você já está no nível ${s.nivel} e ainda faltam ${pend} ponto(s) deste marco.`));
    box.append(el("div", "apagado", f.titulo));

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
      const chips = el("div", "chips");
      for (const sp of x.suportes) {
        const c = el("span", "chip " + (sp.tem ? "tem" : sp.temSolto ? "solto" : "falta"), sp.nome);
        c.title = sp.tem ? "Já está no grupo certo" : sp.temSolto ? "Você tem, mas em outro grupo" : "Falta este suporte";
        chips.append(c);
      }
      corpo.append(chips);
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
      for (const m of x.it.mods || []) mods.append(el("li", x.falta && x.falta.includes(m) ? "falta" : "tem", m));
      corpo.append(mods);
      box.append(l);
    }

    // árvore
    const a = r.arvore;
    box.append(el("h4", null, `Árvore: ${a.tem} de ${a.total} pontos da referência`));
    if (a.notaveis.length) {
      const { l, corpo } = Rebuild.linha(estadoF === "futuro" ? "futuro" : "ruim", el("span", null, "Notáveis que faltam:"));
      const chips = el("div", "chips");
      for (const n of a.notaveis) chips.append(el("span", "chip falta", n.nome));
      corpo.append(chips);
      box.append(l);
    }
    if (a.ascendencia.length) {
      const { l, corpo } = Rebuild.linha(estadoF === "futuro" ? "futuro" : "parcial", el("span", null, "Ascendência que falta:"));
      const chips = el("div", "chips");
      for (const n of a.ascendencia) chips.append(el("span", "chip falta", n.nome));
      corpo.append(chips);
      box.append(l);
    }
    if (a.comuns) box.append(el("div", "apagado", `+ ${a.comuns} ponto(s) pequeno(s) no caminho.`));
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
      if (d.atrasado) alertas.push(`Nível ${f.nivelMin}: ${d.pend} ponto(s) do marco ainda não feitos`);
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
