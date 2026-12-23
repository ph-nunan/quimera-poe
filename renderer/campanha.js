// Quimera: aba Campanha. Checklist por ato, "você está aqui" vindo do log do jogo,
// e o preparo para cada chefe (chefes.js) dentro do passo do chefe.
"use strict";

const TAGS = {
  obrigatorio: ["OBRIGATÓRIO", "t-obrigatorio", "Sem isso a campanha não anda."],
  buff: ["BUFF PERMANENTE", "t-buff", "Dá um bônus que fica para sempre no personagem (ponto de passiva, Spirit, resistência, vida…). No Hardcore, vale sempre pegar."],
  equipar: ["EQUIPAR", "t-equipar", "A recompensa é um item/gema para usar na hora."],
  chefe: ["CHEFE", "t-chefe", "Tem chefe aqui: abra o Preparo antes de entrar."],
  ascendencia: ["ASCENDÊNCIA", "t-ascendencia", "Dá pontos de ascendência (os mais importantes do jogo)."],
  pular: ["PODE PULAR", "t-pular", "Opcional de verdade: só vá se sobrar tempo."],
};

// Em que ato e passo a área atual cai?
function localizar(areaId) {
  if (!Q.campanha || !areaId) return null;
  for (const ato of Q.campanha.atos) {
    const p = todosPassos(ato.passos).find((x) => x.areaId && x.areaId === areaId);
    if (p) return { ato, passo: p };
  }
  // cidade ou área sem passo próprio: deduz o ato pelo número (G3_town → ato 3)
  const m = /^G(\d+)_/.exec(areaId);
  if (m) {
    const ato = Q.campanha.atos.find((a) => a.id === "ato" + m[1]);
    if (ato) return { ato, passo: null };
  }
  return null;
}

function nomeArea(areaId) {
  const loc = localizar(areaId);
  if (loc && loc.passo) return loc.passo.zona;
  if (/_town$/.test(areaId)) return "cidade";
  if (/^Hideout/.test(areaId)) return "seu hideout";
  return areaId;
}

const Campanha = {
  desenharAqui() {
    const box = $("#aqui");
    box.innerHTML = "";
    if (!Q.area) {
      box.append("Ainda não li nenhuma área no log do jogo. Entre numa área e ela aparece aqui.");
      return;
    }
    const loc = localizar(Q.area.areaId);
    box.append("📍 Você está em ");
    box.append(el("b", null, nomeArea(Q.area.areaId)));
    if (loc) box.append(` · ${loc.ato.nome}`);
    box.append(` · área nível ${Q.area.nivelArea}`);
    if (loc && loc.passo) {
      const b = el("button", "pular-para", "ir para o passo");
      b.onclick = () => {
        Campanha.abrirAto(loc.ato.id);
        Campanha.rolarParaAtual();
      };
      box.append(b);
    }
  },

  desenharAtos() {
    const box = $("#atos");
    box.innerHTML = "";
    const atual = Q.area && localizar(Q.area.areaId);
    for (const ato of Q.campanha.atos) {
      const lista = todosPassos(ato.passos);
      const feitos = lista.filter((p) => Q.progresso.feitos[p.id]).length;
      const b = el("button", "ato-btn", ato.nome);
      if (ato.id === Q.progresso.atoAberto) b.classList.add("ativo");
      if (atual && atual.ato.id === ato.id) b.classList.add("atual");
      const barra = el("span", "barra");
      barra.style.width = (lista.length ? (100 * feitos) / lista.length : 0) + "%";
      b.append(barra);
      b.title = `${feitos} de ${lista.length} feitos`;
      b.onclick = () => Campanha.abrirAto(ato.id);
      box.append(b);
    }
  },

  desenharResumo(ato) {
    const box = $("#resumo-ato");
    box.innerHTML = "";
    const partes = [];
    if (ato.niveis) partes.push(["Níveis ", ato.niveis]);
    if (ato.penalidadeRes != null) partes.push(["Penalidade de resistência: ", `${ato.penalidadeRes}%`]);
    if (ato.penalidadeResAoSair != null) partes.push(["depois do chefe: ", `${ato.penalidadeResAoSair}%`]);
    if (ato.chefeFinal) partes.push(["Chefe final: ", `${ato.chefeFinal.nome}${ato.chefeFinal.dano?.length ? " (" + ato.chefeFinal.dano.join(", ") + ")" : ""}`]);
    partes.forEach(([rot, val], i) => {
      if (i) box.append(" · ");
      box.append(rot);
      box.append(el("b", null, val));
    });
  },

  visivelPorFiltro(p) {
    const tags = p.tags || [];
    if (!Q.progresso.mostrarPulaveis && tags.includes("pular") && !tags.includes("obrigatorio") && !tags.includes("buff")) return false;
    if (!Q.progresso.mostrarFeitos && Q.progresso.feitos[p.id] && !(p.sub && p.sub.length)) return false;
    return true;
  },

  desenharPasso(p, numero, ato) {
    const li = el("li", "passo");
    li.dataset.id = p.id;
    const tags = p.tags || [];
    if (tags.includes("pular")) li.classList.add("e-pular");
    if (Q.progresso.feitos[p.id]) li.classList.add("feito");
    const ehAqui = Q.area && p.areaId && p.areaId === Q.area.areaId;
    if (ehAqui) li.classList.add("atual");

    const linha = el("div", "linha");
    const cb = el("input");
    cb.type = "checkbox";
    cb.checked = !!Q.progresso.feitos[p.id];
    cb.title = "Marcar como feito";
    cb.onchange = () => {
      if (cb.checked) Q.progresso.feitos[p.id] = Date.now();
      else delete Q.progresso.feitos[p.id];
      salvarProgresso();
      Campanha.desenhar(false);
    };
    linha.append(cb);

    const corpo = el("div", "corpo");
    const cab = el("div", "cab");
    if (numero) cab.append(el("span", "num", numero));
    cab.append(el("span", "zona", p.zona));
    if (ehAqui) cab.append(el("span", "marcador-aqui", "VOCÊ ESTÁ AQUI"));
    for (const t of tags) if (TAGS[t]) {
      const chip = el("span", "tag " + TAGS[t][1], TAGS[t][0]);
      chip.title = TAGS[t][2] || "";
      cab.append(chip);
    }
    if (p.confianca === "baixa" || p.confianca === "media") {
      const t = el("span", "tag t-baixa", p.confianca === "baixa" ? "⚠ NÃO CONFIRMADO" : "? FONTE INCERTA");
      t.title = "As fontes discordam ou o dado pode ser de antes da 1.0. Se no jogo for diferente, me conte que eu corrijo o guia.";
      t.title = p.confianca === "baixa" ? "Não consegui confirmar este passo para o 1.0" : "As fontes divergem ou só uma confirma este passo";
      cab.append(t);
    }
    corpo.append(cab);
    if (p.titulo) corpo.append(el("div", "titulo", p.titulo));
    if (p.detalhe) corpo.append(el("div", "detalhe", p.detalhe));
    if (p.recompensa) corpo.append(el("div", "recompensa", p.recompensa));
    if (tags.includes("chefe") && !Q.progresso.feitos[p.id]) corpo.append(Chefes.cartao(p, ato));

    if (p.sub && p.sub.length) {
      const aberto = Q.progresso.abertos[p.id] !== false; // aberto por padrão
      const bt = el("button", "expandir", `${aberto ? "▾" : "▸"} dentro desta área (${p.sub.length})`);
      bt.onclick = () => {
        Q.progresso.abertos[p.id] = !aberto;
        salvarProgresso();
        Campanha.desenhar(false);
      };
      corpo.append(bt);
      if (aberto) {
        const ol = el("ol");
        p.sub.filter(Campanha.visivelPorFiltro).forEach((s) => ol.append(Campanha.desenharPasso(s, null, ato)));
        corpo.append(ol);
      }
    }
    linha.append(corpo);
    li.append(linha);
    return li;
  },

  desenharPassos() {
    const ato = Q.campanha.atos.find((a) => a.id === Q.progresso.atoAberto) || Q.campanha.atos[0];
    Q.progresso.atoAberto = ato.id;
    Campanha.desenharResumo(ato);
    const ol = $("#passos");
    ol.innerHTML = "";
    let n = 0;
    for (const p of ato.passos) {
      n++;
      if (!Campanha.visivelPorFiltro(p)) continue;
      ol.append(Campanha.desenharPasso(p, n + ".", ato));
    }
  },

  desenhar(rolar) {
    if (!Q.campanha) return;
    Campanha.desenharAqui();
    Campanha.desenharAtos();
    Campanha.desenharPassos();
    Campanha.alertas();
    if (rolar) Campanha.rolarParaAtual();
  },

  // alerta na aba quando o próximo chefe do seu ato tem algo faltando
  alertas() {
    const loc = Q.area && localizar(Q.area.areaId);
    if (!loc || !Q.sync) return definirAlertas("campanha", []);
    const proximo = todosPassos(loc.ato.passos).find((p) => (p.tags || []).includes("chefe") && !Q.progresso.feitos[p.id]);
    if (!proximo) return definirAlertas("campanha", []);
    const faltas = Chefes.avaliar(proximo, loc.ato).itens.filter((i) => i.estado === "ruim");
    definirAlertas("campanha", faltas.length ? [`${proximo.zona}: ${faltas.length} ponto(s) para arrumar antes do chefe`] : []);
  },

  rolarParaAtual() {
    requestAnimationFrame(() => {
      const atual = document.querySelector(".passo.atual");
      if (atual) atual.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  },

  abrirAto(id) {
    Q.progresso.atoAberto = id;
    salvarProgresso();
    Campanha.desenhar(false);
    $("#aba-campanha").scrollTop = 0;
  },

  semCampanha(info) {
    const box = $("#passos");
    box.innerHTML = "";
    const a = el("div", "aviso");
    a.append(`Ainda não tenho os dados da campanha (${info.erro}).`, el("br"), `Arquivo esperado: ${info.arquivo}`, el("br"));
    const b = el("button", null, "Tentar de novo");
    b.onclick = async () => Campanha.carregar(await window.quimera.recarregarCampanha());
    a.append(b);
    box.append(a);
  },

  carregar(info) {
    if (!info.ok) return Campanha.semCampanha(info);
    Q.campanha = info.dados;
    // as provas de ascendência viram uma aba própria, ao lado dos atos
    if (Array.isArray(Q.campanha.ascendencia) && !Q.campanha.atos.some((a) => a.id === "asc")) {
      Q.campanha.atos.push({
        id: "asc",
        nome: "Ascendência",
        passos: Q.campanha.ascendencia.map((t) => ({
          id: "asc-" + t.ordem,
          zona: t.nome,
          areaId: t.areaId,
          titulo: `${t.ordem}ª ascendência`,
          detalhe: t.onde,
          tags: ["ascendencia"],
          confianca: t.confianca,
        })),
      });
    }
    const loc = Q.area && localizar(Q.area.areaId);
    if (!Q.progresso.atoAberto && loc) Q.progresso.atoAberto = loc.ato.id;
    Campanha.desenhar(true);
  },

  iniciar() {
    $("#f-pular").checked = Q.progresso.mostrarPulaveis !== false;
    $("#f-feitos").checked = Q.progresso.mostrarFeitos !== false;
    $("#f-pular").onchange = (e) => {
      Q.progresso.mostrarPulaveis = e.target.checked;
      salvarProgresso();
      Campanha.desenhar(false);
    };
    $("#f-feitos").onchange = (e) => {
      Q.progresso.mostrarFeitos = e.target.checked;
      salvarProgresso();
      Campanha.desenhar(false);
    };
    aoMudar((oque) => {
      if (oque === "area") {
        const loc = localizar(Q.area.areaId);
        if (loc) Q.progresso.atoAberto = loc.ato.id; // segue você de ato em ato
        Campanha.desenhar(true);
      }
      if (oque === "sync") Campanha.desenhar(false);
    });
  },
};
