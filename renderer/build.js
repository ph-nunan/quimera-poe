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
