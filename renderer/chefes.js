// Quimera: preparo para chefe. Compara o que o chefe bate (tipos de dano) com o seu
// último Sync: resistências na penalidade do ato, vida/ES pelo seu tipo de defesa,
// gemas no nível máximo e frascos. Tudo que é estimativa aparece marcado como estimativa.
"use strict";

const NOME_DANO = { Physical: "físico", Fire: "fogo", Cold: "gelo", Lightning: "raio", Chaos: "caos" };
const RES_DO_DANO = { Fire: "FireResist", Cold: "ColdResist", Lightning: "LightningResist", Chaos: "ChaosResist" };

// Chefes que mais matam no Hardcore e o que já está confirmado sobre o dano deles.
// Os chefes finais vêm do arquivo da campanha (chefeFinal.dano, com fonte).
const CHEFES_PERIGOSOS = {
  "a1-08a": { perigo: "Névoa reduz a visão; golpes fortes de perto." },
  "a1-12": { perigo: "Chefe final do ato: muitas ondas de dano em área." },
  "a2-05": { perigo: "Porta da 1ª ascendência; fique longe dos ataques giratórios." },
  "a2-06": { perigo: "Golpes lentos e muito fortes. Esquive dos saltos." },
  "a2-12": { perigo: "Chefe final do ato, duas fases." },
  "a3-12": { dano: ["Chaos", "Physical"], perigo: "Bate muito caos. Resistência a caos negativa mata no Hardcore.", fonte: "luta registrada nesta run" },
  "a3-14": { perigo: "Chefe final do ato, a fase do robô bate de todos os elementos." },
  "a4-04": { perigo: "Dá +10% de raio permanente ao matar." },
  "a4-10b": { perigo: "Chefe final do ato." },
  "a5-15": { perigo: "Chefe final do ato." },
  "a6-04": { perigo: "Chefe final da campanha." },
};

// Meta de vida para Hardcore por ato (estimativa do Quimera, não é regra do jogo)
const META_VIDA_HC = { 1: 450, 2: 650, 3: 850, 4: 1050, 5: 1300, 6: 1500, 7: 1800 };

const PALAVRAS_DANO = [
  [/f[íi]sic|physical/i, "Physical"],
  [/\bfogo\b|fire/i, "Fire"],
  [/\bgelo\b|\bfrio\b|cold/i, "Cold"],
  [/\braio\b|el[ée]tric|lightning/i, "Lightning"],
  [/\bcaos\b|chaos|veneno|poison/i, "Chaos"],
];

const Chefes = {
  numeroDoAto(ato) {
    const m = /ato(\d+)/.exec(ato.id || "");
    return m ? Number(m[1]) : 7;
  },

  ehFinal(p, ato) {
    const chefes = (ato.passos || []).filter((x) => (x.tags || []).includes("chefe"));
    return /^final/i.test(p.titulo || "") || chefes[chefes.length - 1] === p;
  },

  // o que se sabe do dano deste chefe, e de onde veio
  dano(p, ato) {
    const curado = CHEFES_PERIGOSOS[p.id];
    if (curado && curado.dano) return { tipos: curado.dano, fonte: curado.fonte };
    if (Chefes.ehFinal(p, ato) && ato.chefeFinal && ato.chefeFinal.dano) return { tipos: ato.chefeFinal.dano, fonte: ato.chefeFinal.fonte };
    const texto = `${p.titulo || ""} ${p.detalhe || ""}`;
    const tipos = PALAVRAS_DANO.filter(([re]) => re.test(texto)).map(([, t]) => t);
    // "+10% frio" no título é recompensa, não dano do chefe
    if (/\+\d+%/.test(p.titulo || "")) return { tipos: [], fonte: null };
    return { tipos, fonte: tipos.length ? "texto do passo" : null };
  },

  tipoDefesa(s) {
    const ev = s.Evasion || 0;
    const ar = s.Armour || 0;
    const es = s.EnergyShield || 0;
    if (es > (s.Life || 0) * 0.6 && es >= ev && es >= ar) return "es";
    if (ar > ev) return "armadura";
    return "evasao";
  },

  avaliar(p, ato) {
    const s = Q.sync && Q.sync.stats;
    const d = Chefes.dano(p, ato);
    const itens = [];
    if (!s) return { dano: d, itens, semSync: true };
    const nAto = Chefes.numeroDoAto(ato);
    const penalAqui = ato.penalidadeRes != null ? ato.penalidadeRes : -10 * Math.max(0, nAto - 1);
    const ajuste = penalAqui - (Q.sync.penalidade || 0); // seu Sync já tem a penalidade do ato em que foi feito
    const tiposRes = d.tipos.length ? d.tipos.filter((t) => RES_DO_DANO[t]) : ["Fire", "Cold", "Lightning"];
    for (const t of tiposRes) {
      const atual = s[RES_DO_DANO[t]] || 0;
      const estimado = Math.min(75, atual + (ajuste < 0 ? ajuste : 0));
      const meta = t === "Chaos" ? 0 : 75;
      const estado = estimado >= meta ? "bom" : t === "Chaos" && estimado > -30 ? "aviso" : "ruim";
      let texto = `Resistência a ${NOME_DANO[t]}: ${num(estimado)}%`;
      if (ajuste < 0 && atual !== estimado) texto += ` (hoje ${num(atual)}%, a penalidade aqui é ${penalAqui}%)`;
      if (estado !== "bom") texto += ` · falta ${num(meta - estimado)}% para ${meta}%`;
      itens.push({ estado, texto });
    }
    if (!d.tipos.includes("Chaos") && (s.ChaosResist || 0) < 0) itens.push({ estado: "aviso", texto: `Resistência a caos ${num(s.ChaosResist)}%: negativa ainda pesa em qualquer chefe.` });

    const tipo = Chefes.tipoDefesa(s);
    const meta = META_VIDA_HC[nAto] || 1000;
    const pool = tipo === "es" ? (s.Life || 0) + (s.EnergyShield || 0) : s.Life || 0;
    itens.push({
      estado: pool >= meta ? "bom" : pool >= meta * 0.8 ? "aviso" : "ruim",
      texto: `${tipo === "es" ? "Vida + Energy Shield" : "Vida"}: ${num(pool)} · meta Hardcore estimada para o ato ${nAto}: ${num(meta)}`,
    });
    if (tipo === "evasao") itens.push({ estado: "info", texto: `Defesa principal: evasão (${num(s.Evasion)}). Contra golpe físico grande, evasão não segura tudo: esquive os ataques marcados.` });
    else if (tipo === "armadura") itens.push({ estado: "info", texto: `Defesa principal: armadura (${num(s.Armour)}). Segura bem golpes físicos.` });
    else itens.push({ estado: "info", texto: `Defesa principal: Energy Shield (${num(s.EnergyShield)}). Caos passa por cima do ES: cuide da resistência a caos.` });

    // gemas no nível máximo que o seu nível permite
    const max = Q.sync.gemaNivelMax;
    if (max) {
      const baixas = [];
      for (const g of Q.sync.gemas || []) for (const x of g.gemas || []) if (!x.suporte && x.nivel < max) baixas.push(`${x.nome} ${x.nivel}`);
      itens.push(baixas.length
        ? { estado: "aviso", texto: `Gemas abaixo do nível ${max}: ${baixas.slice(0, 6).join(", ")}${baixas.length > 6 ? "…" : ""}` }
        : { estado: "bom", texto: `Gemas de habilidade no nível máximo (${max}).` });
    }
    const frascos = (Q.sync.itens || []).filter((i) => /^Flask/.test(i.slot));
    const vida = frascos.some((i) => /Life Flask/i.test(`${i.base} ${i.nome}`));
    itens.push(vida ? { estado: "bom", texto: `Frascos: ${frascos.length} equipado(s), com frasco de vida.` } : { estado: "ruim", texto: "Sem frasco de vida equipado." });
    const charms = (Q.sync.itens || []).filter((i) => /^Charm/.test(i.slot));
    if (!charms.length) itens.push({ estado: "aviso", texto: "Nenhum charm equipado." });
    return { dano: d, itens };
  },

  cartao(p, ato) {
    const curado = CHEFES_PERIGOSOS[p.id];
    const final = Chefes.ehFinal(p, ato);
    const box = el("details", "prep-chefe");
    if (curado || final) box.classList.add("perigoso");
    const r = Chefes.avaliar(p, ato);
    const ruins = r.itens.filter((i) => i.estado === "ruim").length;
    const resumo = el("summary");
    resumo.append(el("span", null, curado || final ? "☠ Preparo para o chefe" : "Preparo para o chefe"));
    if (r.semSync) resumo.append(el("span", "apagado", " · faça um Sync"));
    else resumo.append(el("span", ruins ? "ruim" : "bom", ruins ? ` · ${ruins} ponto(s) para arrumar` : " · você está pronto"));
    box.append(resumo);
    if (curado && curado.perigo) box.append(el("div", "detalhe", curado.perigo));
    const d = r.dano;
    box.append(el("div", "detalhe", d.tipos.length
      ? `Dano: ${d.tipos.map((t) => NOME_DANO[t] || t).join(", ")}${d.fonte ? ` (fonte: ${d.fonte.replace(/^https?:\/\//, "").split("/")[0]})` : ""}`
      : "Dano: não confirmado. Conferindo as três resistências."));
    const ul = el("ul", "checagem");
    for (const i of r.itens) ul.append(el("li", i.estado, i.texto));
    box.append(ul);
    if (ruins || (curado && final)) box.open = !!ruins;
    return box;
  },
};
