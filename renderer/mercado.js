// Quimera: aba Mercado. Ctrl+D = preço no trade. Ctrl+F = simula no PoB e diz se vale para você.
// Compra por orçamento = acha os melhores upgrades para o seu dinheiro e a taxa em gold.
// O Quimera nunca compra nada: o botão Comprar abre no navegador a busca só daquele item.
"use strict";

const NOME_STAT = {
  TotalDPS: "Dano", Life: "Vida", EnergyShield: "Energy Shield", Evasion: "Evasão", Spirit: "Spirit",
  FireResist: "Res. fogo", ColdResist: "Res. gelo", LightningResist: "Res. raio", ChaosResist: "Res. caos",
  Armour: "Armadura", Mana: "Mana", Str: "Força", Dex: "Destreza", Int: "Inteligência", EffectiveMovementSpeedMod: "Velocidade",
};
const MOEDA = { exalted: "ex", divine: "div", chaos: "chaos", gold: "gold", regal: "regal", alch: "alch", annul: "annul" };

const Mercado = {
  comprados: new Set(),

  fmt(p, moeda) {
    return p == null ? "sem preço" : `${num(p, 1)} ${MOEDA[moeda] || moeda || ""}`;
  },

  // ganha / perde / igual, em linhas fáceis de ler
  deltas(r) {
    const box = el("div", "deltas");
    const ganha = el("div", "ganha");
    const perde = el("div", "perde");
    const igual = [];
    for (const [k, v] of Object.entries(r.delta || {})) {
      if (!NOME_STAT[k]) continue;
      const txt = k === "TotalDPS" ? `${NOME_STAT[k]} ${sinal(r.dpsPct, 1)}%` : `${NOME_STAT[k]} ${sinal(v)}`;
      if (Math.abs(v) < 0.5) igual.push(NOME_STAT[k]);
      else if (v > 0) ganha.append(el("span", "chip tem", txt));
      else perde.append(el("span", "chip falta", txt));
    }
    if (ganha.children.length) box.append(el("b", null, "Ganha: "), ganha);
    if (perde.children.length) box.append(el("b", null, "Perde: "), perde);
    if (igual.length) box.append(el("div", "apagado", `Igual: ${igual.join(", ")}`));
    if (r.faltaAtributo && r.faltaAtributo.length) box.append(el("div", "alerta", `⚠ Falta atributo para usar: ${r.faltaAtributo.join(", ")}`));
    return box;
  },

  veredito(r) {
    if (r.bloqueio && r.bloqueio.length) return ["ruim", `Não troque: ${r.bloqueio.join("; ")}`];
    if (r.faltaAtributo && r.faltaAtributo.length) return ["ruim", "Não use ainda: falta atributo"];
    if (r.nota > 15) return ["bom", "Vale muito para a sua build"];
    if (r.nota > 5) return ["bom", "Vale para a sua build"];
    if (r.nota > -5) return ["aviso", "Quase igual ao que você usa"];
    return ["ruim", "Pior que o seu item atual"];
  },

  cartaoListagem(x) {
    const c = el("div", "listagem");
    if (x.icone) {
      const img = el("img", "icone-item");
      img.src = x.icone;
      img.alt = "";
      c.append(img);
    }
    const corpo = el("div", "corpo");
    corpo.append(el("div", "nome-item", x.nome));
    const p = el("div", "preco");
    p.append(el("b", null, Mercado.fmt(x.preco, x.moeda)));
    if (x.precoEx != null && x.moeda !== "exalted") p.append(el("span", "apagado", ` (≈ ${num(x.precoEx, 1)} ex)`));
    p.append(el("span", "apagado", ` · taxa ${num(x.taxa)} gold`));
    corpo.append(p);
    if (x.mods && x.mods.length) {
      const ul = el("ul", "mods");
      for (const m of x.mods.slice(0, 6)) ul.append(el("li", null, m));
      corpo.append(ul);
    }
    c.append(corpo);
    return c;
  },

  async preco(texto) {
    const box = $("#mercado-item");
    box.innerHTML = "";
    const c = el("div", "cartao");
    c.append(el("h3", null, "💰 Quanto vale"), el("div", "apagado", "Procurando no trade…"));
    box.append(c);
    const r = await window.quimera.precificar(texto);
    c.innerHTML = "";
    c.append(el("h3", null, "💰 Quanto vale"));
    if (!r.ok) return c.append(el("div", "aviso", r.erro));
    c.append(el("div", "nome-item", [r.item.nome, r.item.base].filter(Boolean).join(" · ")));
    if (!r.listagens.length) c.append(el("div", "aviso", "Ninguém está vendendo algo parecido agora."));
    else {
      const precos = r.listagens.filter((x) => x.preco != null);
      const m = precos[0];
      c.append(el("div", "resumo-preco", `${r.total} à venda · mais barato: ${m ? Mercado.fmt(m.preco, m.moeda) : "–"}${precos[2] ? " · 3º: " + Mercado.fmt(precos[2].preco, precos[2].moeda) : ""}`));
      if (r.afrouxou) c.append(el("div", "apagado", "Poucos iguais: comparei só pelos 3 mods principais."));
      for (const x of r.listagens.slice(0, 5)) c.append(Mercado.cartaoListagem(x));
    }
    if (r.linkBusca) c.append(botaoLink("Ver a busca no trade", r.linkBusca, "botao secundario"));
  },

  // Ctrl+D: diagnóstico completo do item. Três partes ao mesmo tempo:
  // preço no trade (se vende), simulação no PoB (se equipa) e a leitura da IA (o que é, missão, build, o que fazer).
  async diagnostico(texto) {
    const box = $("#mercado-item");
    box.innerHTML = "";
    const c = el("div", "cartao diag");
    const li = await window.quimera.lerItem(texto);
    const item = (li.ok && li.item) || {};
    const nome = [item.nome, item.base].filter(Boolean).join(" · ") || "Item";
    c.append(el("h3", null, "🔍 Diagnóstico do item"));
    c.append(el("div", "nome-item", nome));
    c.append(el("div", "apagado", [item.raridade, item.classe, item.nivelReq ? "exige nível " + item.nivelReq : null].filter(Boolean).join(" · ")));
    box.append(c);
    const missao = /quest/i.test(item.classe || "");
    const equipavel = /Armour|Helmet|Glove|Boot|Belt|Amulet|Ring|Quiver|Shield|Foci|Bow|Crossbow|Wand|Stave|Sceptre|Mace|Spear|Charm|Flask/.test(item.classe || "");
    const vende = !missao && item.raridade !== "Normal" || /Currency|Gem|Rune|Soul Core|Waystone|Tablet|Omen|Fragment/i.test(item.classe || "");

    const secao = (titulo) => {
      const d = el("div", "diag-secao");
      d.append(el("h4", null, titulo));
      const corpo = el("div", null);
      corpo.append(el("div", "apagado", "carregando…"));
      d.append(corpo);
      c.append(d);
      return corpo;
    };
    const sIA = secao(missao ? "📜 O que é · missão · sua build (IA)" : "📜 O que é e onde entra na sua build (IA)");
    const sPob = equipavel ? secao("⚖ Simulado no PoB com o seu personagem") : null;
    const sPreco = vende ? secao("💰 Valor de mercado") : null;
    if (missao) sIA.parentElement.append(el("div", "apagado", "Item de missão não se vende: o preço não se aplica."));

    let extras = [];
    const pPob = equipavel
      ? window.quimera.avaliar(texto).then((r) => {
          sPob.innerHTML = "";
          if (!r.ok) return sPob.append(el("div", "aviso", r.erro));
          const [cls, txt] = Mercado.veredito(r);
          sPob.append(el("div", "veredito " + cls, txt));
          sPob.append(el("div", "apagado", `Comparado com o que você usa em ${NOME_SLOT[r.slot] || r.slot}.`));
          sPob.append(Mercado.deltas(r));
          extras.push(`Simulação no PoB trocando ${r.slot}: dano ${r.dpsPct}% , vida ${r.delta.Life}, resistências fogo/gelo/raio ${r.delta.FireResist}/${r.delta.ColdResist}/${r.delta.LightningResist}${r.bloqueio && r.bloqueio.length ? ", BLOQUEIO: " + r.bloqueio.join("; ") : ""}${r.faltaAtributo && r.faltaAtributo.length ? ", falta atributo: " + r.faltaAtributo.join(", ") : ""}.`);
        })
      : Promise.resolve();
    const pPreco = vende
      ? (() => {
          // o trade pode segurar a consulta (limite por minuto): avisa em vez de girar para sempre
          let fim = false;
          const avisos = [
            [20000, "O trade está segurando as consultas (limite por minuto). Ainda tentando…"],
            [75000, "O trade continua no limite. Vou seguir tentando por mais 1 min — o resto do diagnóstico já vale."],
          ].map(([ms, txt]) => setTimeout(() => {
            if (!fim) {
              sPreco.innerHTML = "";
              sPreco.append(el("div", "apagado", txt));
            }
          }, ms));
          const desiste = setTimeout(() => {
            if (!fim) {
              fim = true;
              sPreco.innerHTML = "";
              sPreco.append(el("div", "aviso", "O trade não respondeu a tempo (limite de consultas). Tente de novo em 1 minuto. Entrar na conta da GGG em ⚙ Ajustes aumenta o limite."));
            }
          }, 150000);
          return window.quimera.precificar(texto).then((r) => {
          if (fim) return;
          fim = true;
          avisos.forEach(clearTimeout);
          clearTimeout(desiste);
          sPreco.innerHTML = "";
          if (!r.ok) return sPreco.append(el("div", "aviso", r.erro));
          if (!r.listagens.length) {
            sPreco.append(el("div", "aviso", "Ninguém está vendendo algo parecido agora: provavelmente vale pouco (ou é raro demais para comparar)."));
            extras.push("Trade: ninguém vendendo algo parecido.");
          } else {
            const precos = r.listagens.filter((x) => x.preco != null);
            const m = precos[0];
            sPreco.append(el("div", "resumo-preco", `${r.total} à venda · mais barato: ${m ? Mercado.fmt(m.preco, m.moeda) : "–"}${precos[2] ? " · 3º: " + Mercado.fmt(precos[2].preco, precos[2].moeda) : ""}`));
            if (r.afrouxou) sPreco.append(el("div", "apagado", "Poucos iguais: comparei só pelos 3 mods principais."));
            for (const x of r.listagens.slice(0, 3)) sPreco.append(Mercado.cartaoListagem(x));
            extras.push(`Trade: ${r.total} parecidos à venda, mais barato ${m ? Mercado.fmt(m.preco, m.moeda) : "?"}${precos[2] ? ", 3º mais barato " + Mercado.fmt(precos[2].preco, precos[2].moeda) : ""}.`);
          }
          if (r.linkBusca) sPreco.append(botaoLink("Ver a busca no trade", r.linkBusca, "botao secundario"));
          });
        })()
      : Promise.resolve();

    // a IA espera o preço e a simulação (até 25 s) para usar os números medidos
    await Promise.race([Promise.allSettled([pPob, pPreco]), new Promise((r) => setTimeout(r, 25000))]);
    sIA.innerHTML = "";
    sIA.append(el("div", "apagado", missao ? "A IA está lendo o item e pesquisando a missão (pode levar até 1 min)…" : "A IA está lendo o item…"));
    const r = await window.quimera.diagnosticoIA(texto, extras.join("\n"));
    sIA.innerHTML = "";
    if (r.uso) {
      Q.uso = r.uso;
      desenharUso();
    }
    if (!r.ok) {
      sIA.append(el("div", "aviso", `IA: ${r.erro}`));
      sIA.append(el("div", "apagado", "Configure a IA em ⚙ Ajustes. O preço e a simulação acima continuam valendo."));
      return;
    }
    sIA.append(textoIA(r.texto));
  },

  async avaliar(texto) {
    const box = $("#mercado-item");
    box.innerHTML = "";
    const c = el("div", "cartao");
    c.append(el("h3", null, "⚖ Vale para mim?"), el("div", "apagado", "Simulando no PoB com o seu personagem…"));
    box.append(c);
    const r = await window.quimera.avaliar(texto);
    c.innerHTML = "";
    c.append(el("h3", null, "⚖ Vale para mim?"));
    if (!r.ok) return c.append(el("div", "aviso", r.erro));
    const [cls, txt] = Mercado.veredito(r);
    c.append(el("div", "nome-item", [r.item.nome, r.item.base].filter(Boolean).join(" · ")));
    c.append(el("div", "veredito " + cls, txt));
    c.append(el("div", "apagado", `Comparado com o que você usa em ${NOME_SLOT[r.slot] || r.slot}.`));
    c.append(Mercado.deltas(r));
  },

  // ---------- carteira: várias moedas, convertidas para exaltado pelo poe.ninja ----------
  cot: null,
  carteira: [],

  async carregarCotacoes() {
    const r = await window.quimera.cotacoes();
    if (r.ok) Mercado.cot = r;
    const salva = (Q.config && Q.config.carteira) || [{ id: "divine", qtd: 0 }, { id: "exalted", qtd: 10 }, { id: "chaos", qtd: 0 }];
    Mercado.carteira = salva.map((x) => ({ ...x }));
    Mercado.desenharCarteira();
  },

  valorEx(m) {
    const c = Mercado.cot && Mercado.cot.lista.find((x) => x.id === m.id);
    return c ? (Number(m.qtd) || 0) * c.ex : 0;
  },

  desenharCarteira() {
    const box = $("#carteira");
    box.innerHTML = "";
    const lista = (Mercado.cot && Mercado.cot.lista) || [{ id: "exalted", nome: "Exalted Orb", ex: 1 }];
    Mercado.carteira.forEach((m, i) => {
      const linha = el("div", "moeda-linha");
      const sel = el("select");
      for (const c of lista) {
        const o = el("option", null, `${c.nome} (${c.ex >= 1 ? num(c.ex, 1) + " ex" : "1 ex = " + num(1 / c.ex, 0)})`);
        o.value = c.id;
        if (c.id === m.id) o.selected = true;
        sel.append(o);
      }
      sel.onchange = () => {
        m.id = sel.value;
        Mercado.atualizarTotal();
      };
      const qtd = el("input");
      qtd.type = "number";
      qtd.min = "0";
      qtd.step = "any";
      qtd.value = m.qtd;
      qtd.oninput = () => {
        m.qtd = Number(qtd.value) || 0;
        Mercado.atualizarTotal();
      };
      const tirar = el("button", "botao secundario tirar", "−");
      tirar.title = "Tirar esta moeda";
      tirar.onclick = () => {
        Mercado.carteira.splice(i, 1);
        Mercado.desenharCarteira();
      };
      linha.append(qtd, sel, tirar);
      box.append(linha);
    });
    Mercado.atualizarTotal();
  },

  atualizarTotal() {
    const total = Mercado.carteira.reduce((t, m) => t + Mercado.valorEx(m), 0);
    const velho = Mercado.cot && Mercado.cot.velho ? " (cotação antiga)" : "";
    $("#total-carteira").textContent = Mercado.cot ? `≈ ${num(total, 1)} exaltados no total${velho} · cotação poe.ninja` : "carregando cotações…";
    const resumo = $("#carteira-resumo");
    if (resumo) resumo.textContent = total >= 1 ? `💰 carteira: ≈ ${num(total, 1)} exaltados (edite na sacolinha do canto)` : "carteira vazia — clique na 💰 no canto para dizer quanto você tem";
    clearTimeout(Mercado._salvar);
    Mercado._salvar = setTimeout(async () => {
      Q.config = await window.quimera.gravarConfig({ carteira: Mercado.carteira });
    }, 600);
    return total;
  },

  async pesquisar() {
    const gold = Number($("#c-gold").value);
    const carteira = Mercado.carteira.filter((m) => Number(m.qtd) > 0);
    const exaltados = Mercado.atualizarTotal();
    if (!carteira.length || !(exaltados >= 1)) return toast("Coloque as moedas que quer gastar na carteira.", "erro");
    const prog = $("#compra-progresso");
    const res = $("#compra-resultado");
    prog.classList.remove("oculto");
    res.innerHTML = "";
    $("#btn-pesquisar").disabled = true;
    const r = await window.quimera.comprar({ carteira, gold });
    $("#btn-pesquisar").disabled = false;
    prog.classList.add("oculto");
    if (!r.ok) return res.append(el("div", "aviso", r.erro));
    if (!r.itens.length) {
      const a = el("div", "aviso");
      a.append(el("b", null, `Não achei upgrade que valha com ${num(r.exaltados, 1)} ex.`));
      const ul = el("ul");
      for (const m of r.motivos || []) ul.append(el("li", null, m));
      a.append(ul);
      return res.append(a);
    }
    const cab = el("div", "resumo-preco", `Melhor combinação: ${r.itens.length} item(ns) · ${num(r.gastoEx, 1)} ex de ${num(r.exaltados, 1)} · ${num(r.gastoGold)} gold de taxa`);
    res.append(cab);
    if (r.combo) {
      const t = el("div", "cartao combo");
      t.append(el("b", null, "Tudo junto:"), Mercado.deltas(r.combo));
      res.append(t);
    }
    for (const x of r.itens) res.append(Mercado.cartaoCompra(x));
    if (r.alternativas && r.alternativas.length) {
      const d = el("details", "cartao");
      d.append(el("summary", null, `Outras opções (${r.alternativas.length})`));
      for (const x of r.alternativas) d.append(Mercado.cartaoCompra(x));
      res.append(d);
    }
  },

  cartaoCompra(x) {
    const c = el("div", "cartao compra");
    c.append(el("div", "slot-compra", `${x.nomeSlot}${/Ring \d/.test(x.slot) ? " (" + x.slot.replace("Ring", "anel") + ")" : ""}`));
    c.append(Mercado.cartaoListagem(x));
    c.append(Mercado.deltas(x));
    const acoes = el("div", "linha-form");
    const comprar = botaoLink("Comprar", x.link, "botao");
    comprar.title = "Abre no navegador a busca só deste item. Quem compra é você.";
    const comprei = el("button", "botao secundario", Mercado.comprados.has(x.link) ? "✔ Comprei" : "Comprei");
    if (Mercado.comprados.has(x.link)) comprei.classList.add("feito");
    comprei.onclick = () => {
      Mercado.comprados.add(x.link);
      comprei.textContent = "✔ Comprei";
      comprei.classList.add("feito");
      toast("Boa! Equipe o item; vou fazer um Sync para atualizar a sua build.");
      setTimeout(() => window.quimera.syncAgora(), 1500);
    };
    acoes.append(comprar, comprei);
    c.append(acoes);
    return c;
  },

  iniciar() {
    $("#btn-pesquisar").onclick = () => Mercado.pesquisar();
    $("#bolsa").onclick = () => $("#bolsa-pop").classList.toggle("oculto");
    $("#btn-moeda-mais").onclick = () => {
      const usadas = new Set(Mercado.carteira.map((m) => m.id));
      const prox = ((Mercado.cot && Mercado.cot.lista) || []).find((c) => !usadas.has(c.id));
      Mercado.carteira.push({ id: prox ? prox.id : "exalted", qtd: 1 });
      Mercado.desenharCarteira();
    };
    Mercado.carregarCotacoes();
    $("#btn-m-preco").onclick = () => $("#m-texto").value.trim() && Mercado.diagnostico($("#m-texto").value);
    $("#btn-m-avaliar").onclick = () => $("#m-texto").value.trim() && Mercado.avaliar($("#m-texto").value);
    window.quimera.aoProgressoCompra((p) => {
      const prog = $("#compra-progresso");
      if (p.pct != null) prog.querySelector(".barra-prog span").style.width = p.pct + "%";
      if (p.etapa) prog.querySelector(".etapa").textContent = p.etapa;
    });
    window.quimera.aoItemMercado((d) => {
      trocarAba("mercado");
      if (d.erro) {
        $("#mercado-item").innerHTML = "";
        $("#mercado-item").append(el("div", "aviso", d.erro));
        return;
      }
      if (d.modo === "diagnostico") Mercado.diagnostico(d.texto);
      else if (d.modo === "preco") Mercado.preco(d.texto);
      else Mercado.avaliar(d.texto);
    });
  },
};
