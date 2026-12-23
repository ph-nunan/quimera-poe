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
    p.append(el("b", null, Mercado.fmt(x.preco, x.moeda)), el("span", "apagado", ` · taxa ${num(x.taxa)} gold`));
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

  async pesquisar() {
    const exaltados = Number($("#c-ex").value);
    const gold = Number($("#c-gold").value);
    if (!(exaltados > 0)) return toast("Diga quantos exaltados quer gastar.", "erro");
    const prog = $("#compra-progresso");
    const res = $("#compra-resultado");
    prog.classList.remove("oculto");
    res.innerHTML = "";
    $("#btn-pesquisar").disabled = true;
    const r = await window.quimera.comprar({ exaltados, gold });
    $("#btn-pesquisar").disabled = false;
    prog.classList.add("oculto");
    if (!r.ok) return res.append(el("div", "aviso", r.erro));
    if (!r.itens.length) return res.append(el("div", "aviso", "Não achei upgrade que valha dentro desse dinheiro. Tente com mais exaltados ou mais gold para a taxa."));
    const cab = el("div", "resumo-preco", `Melhor combinação: ${r.itens.length} item(ns) · ${num(r.gastoEx, 1)} ex · ${num(r.gastoGold)} gold de taxa`);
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
    $("#btn-m-preco").onclick = () => $("#m-texto").value.trim() && Mercado.preco($("#m-texto").value);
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
      if (d.modo === "preco") Mercado.preco(d.texto);
      else Mercado.avaliar(d.texto);
    });
  },
};
