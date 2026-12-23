// Quimera: aba Ao vivo. Um print da tela vai para a IA escolhida em Ajustes, junto com o
// resumo da sua build e da referência, e a resposta volta aqui.
"use strict";

const AoVivo = {
  contexto() {
    const s = Q.sync;
    const partes = [];
    if (Q.area) partes.push(`Área atual: ${nomeArea(Q.area.areaId)} (nível ${Q.area.nivelArea})`);
    if (s) {
      const st = s.stats || {};
      partes.push(`Personagem: ${s.ascendencia || s.classe} nível ${s.nivel}, ato ${s.ato}`);
      partes.push(`Habilidades (dano): ${(s.skills || []).slice(0, 5).map((x) => `${x.nome} ${Math.round(x.dps)}`).join(", ")}`);
      partes.push(`Vida ${st.Life}, ES ${st.EnergyShield}, Evasão ${st.Evasion}, Res fogo/gelo/raio/caos ${st.FireResist}/${st.ColdResist}/${st.LightningResist}/${st.ChaosResist}`);
      partes.push(`Itens: ${(s.itens || []).map((i) => `${i.slot}: ${i.nome}`).join("; ")}`);
    }
    const r = Q.referencia;
    if (r && s) {
      const f = r.fases.find((x) => s.nivel >= (x.nivelMin || 1) && s.nivel <= (x.nivelMax || 100)) || r.fases[r.fases.length - 1];
      partes.push(`Build de referência: ${r.nome}${r.autor ? " de " + r.autor : ""}. Fase ${f.titulo}: habilidades ${f.skills.map((x) => `${x.nome} (${x.suportes.join(", ")})`).join("; ")}`);
    }
    return partes.join("\n") || "Sem dados do personagem ainda.";
  },

  async ler() {
    const b = $("#btn-aovivo");
    const out = $("#av-resposta");
    b.disabled = true;
    b.textContent = "Lendo a tela…";
    out.textContent = "";
    const r = await window.quimera.aoVivo($("#av-pergunta").value.trim(), AoVivo.contexto());
    b.disabled = false;
    b.textContent = "👁 Ler minha tela";
    if (r.uso) {
      Q.uso = r.uso;
      desenharUso();
    }
    if (!r.ok) {
      out.append(el("div", "aviso", r.erro));
      return;
    }
    out.textContent = r.texto;
  },

  iniciar() {
    $("#btn-aovivo").onclick = () => AoVivo.ler();
  },
};
