"""Motor do Quimera: conversa com o Path of Building (sem janela) e responde em JSON.

Comandos (sempre imprimem UMA linha JSON no fim):
  listar                                   personagens da conta
  sync [--nome N] [--ato A]                puxa o personagem para o PoB e mede tudo
  simular --slot S --texto ARQ             simula um item (texto copiado do jogo) no seu build
  simular-lote --slot S --json ARQ         simula vários itens do mercado (resultado do fetch)
  importar ALVO [ALVO...]                  lê uma build de referência (link pobb.in, código do PoB,
                                           arquivos .build do planejador do jogo ou uma pasta deles)

Variáveis de ambiente:
  QUIMERA_POB      pasta do Path of Building PoE2
  QUIMERA_DADOS    pasta onde o motor guarda login, referência e histórico
"""
import base64
import glob
import io
import json
import os
import re
import shutil
import sys
import time
import urllib.parse
import urllib.request
import urllib.error
import xml.etree.ElementTree as ET
import zlib

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
DADOS = os.environ.get("QUIMERA_DADOS") or os.path.join(AQUI, "..", "dados")
os.makedirs(DADOS, exist_ok=True)
os.environ.setdefault("QUIMERA_SANDBOX", os.path.join(DADOS, "pob-sandbox"))
from pob_headless import POB, PoB  # noqa: E402

API = "https://api.pathofexile.com"
UA = "Path of Building/headless"
# QUIMERA_COFRE: usar o mesmo arquivo de login de outra ferramenta (evita dois logins se atropelando)
COFRE = os.environ.get("QUIMERA_COFRE") or os.path.join(DADOS, "login-poe.json")
# nome do espaço no planejador do jogo → nome no PoB
SLOT_DO_PLANEJADOR = {"Weapon1": "Weapon 1", "Offhand1": "Weapon 2", "Weapon2": "Weapon 1 Swap", "Offhand2": "Weapon 2 Swap",
                      "Helm1": "Helmet", "BodyArmour1": "Body Armour", "Gloves1": "Gloves", "Boots1": "Boots",
                      "Belt1": "Belt", "Amulet1": "Amulet", "Ring1": "Ring 1", "Ring2": "Ring 2",
                      "Flask1": "Flask 1", "Flask2": "Flask 2", "Charm1": "Charm 1", "Charm2": "Charm 2", "Charm3": "Charm 3"}
SPIRIT_EXTRA = int(os.environ.get("QUIMERA_SPIRIT_EXTRA") or 0)
PENALIDADE = {1: 0, 2: -10, 3: -20, 4: -30, 5: -40, 6: -50, 7: -60}
STATS = ["TotalDPS", "CombinedDPS", "Life", "EnergyShield", "Mana", "Evasion", "Armour", "Spirit",
         "SpiritUnreserved", "FireResist", "ColdResist", "LightningResist", "ChaosResist",
         "Str", "Dex", "Int", "ReqStr", "ReqDex", "ReqInt", "EffectiveMovementSpeedMod",
         # métricas que jogador experiente olha: dano por golpe, velocidade, crítico, acerto e quanto aguenta
         "Speed", "CritChance", "CritMultiplier", "HitChance", "TotalEHP", "PhysicalMaximumHitTaken",
         "FireMaximumHitTaken", "ColdMaximumHitTaken", "LightningMaximumHitTaken", "ChaosMaximumHitTaken",
         "LifeRegenRecovery", "ManaRegenRecovery", "EvadeChance", "BlockChance", "ProjectileSpeedMod",
         "FireResistOverCap", "ColdResistOverCap", "LightningResistOverCap", "AilmentThreshold", "FreezeBuildupAvg"]


class Erro(Exception):
    def __init__(self, codigo, msg):
        super().__init__(msg)
        self.codigo = codigo


def responder(dados):
    sys.stdout.write(json.dumps(dados, ensure_ascii=False) + "\n")
    sys.stdout.flush()


# ---------------------------------------------------------------- login da GGG
def _renovar(refresh):
    body = ("client_id=pob&grant_type=refresh_token&refresh_token=" + refresh).encode()
    req = urllib.request.Request("https://www.pathofexile.com/oauth/token", data=body, headers={
        "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded"})
    with urllib.request.urlopen(req, timeout=30) as r:
        d = json.loads(r.read().decode("utf-8"))
    t = {"access": d["access_token"], "refresh": d["refresh_token"], "exp": int(time.time()) + int(d["expires_in"])}
    with open(COFRE, "w", encoding="utf-8") as f:
        json.dump(t, f)
    return t["access"]


def token():
    """Usa o login do PoB (só leitura). Quando vence, renova e guarda num cofre próprio do Quimera.

    O cofre antigo é renomeado (nunca apagado) quando não serve mais.
    """
    agora = time.time() + 60
    if os.path.exists(COFRE):
        t = json.load(open(COFRE, encoding="utf-8"))
        if t["exp"] > agora:
            return t["access"]
        try:
            return _renovar(t["refresh"])
        except Exception:
            os.replace(COFRE, COFRE + ".velho")  # o login do PoB pode ter sido renovado: tenta ele
    cfg = os.path.join(POB, "Settings.xml")
    if not os.path.exists(cfg):
        raise Erro("POB_NAO_ACHADO", f"Não achei o Path of Building em: {POB}")
    acc = ET.parse(cfg).getroot().find("Accounts")
    if acc is None or not acc.get("lastRefreshToken"):
        raise Erro("LOGIN_PERDIDO", "O PoB não está logado. Abra o PoB > Import > Authorize uma vez.")
    if int(acc.get("tokenExpiry", "0")) > agora:
        return acc.get("lastToken")
    try:
        return _renovar(acc.get("lastRefreshToken"))
    except Exception:
        raise Erro("LOGIN_PERDIDO", "O login do PoE venceu. Abra o PoB > Import > Authorize uma vez.")


def api_get(path, tok):
    req = urllib.request.Request(API + path, headers={"Authorization": "Bearer " + tok, "User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8")


def escolher(chars, nome):
    if nome:
        for c in chars:
            if c["name"].lower() == nome.lower():
                return c
        raise Erro("PERSONAGEM", f"Personagem {nome} não encontrado na conta.")

    def liga(c):
        return (c.get("league") or "").lower()
    atuais = [c for c in chars if "early access" not in liga(c)] or chars
    return max(atuais, key=lambda c: (c.get("current", False), c.get("level", 0)))


# ---------------------------------------------------------------- leitura do PoB
def nivel_max_gema(p, nivel_char):
    """Maior nível de gema que o nível do personagem permite (tabela da gema principal)."""
    return p.lua_eval(f"""
        for _, g in pairs(build.data.gems) do
          if g.grantedEffect and g.grantedEffect.levels and not g.grantedEffect.support then
            local melhor = 1
            for lv, l in pairs(g.grantedEffect.levels) do
              if l.levelRequirement and l.levelRequirement <= {nivel_char} and lv > melhor then melhor = lv end
            end
            if melhor > 1 then return melhor end
          end
        end
        return 1""")


def ler_build(p):
    """Tudo que as abas precisam, lido do build carregado no PoB."""
    dados = p.lua_eval("""
      local dk = require "dkjson"
      local out = { gemas = {}, itens = {}, arvore = {} }
      for i, g in ipairs(build.skillsTab.socketGroupList) do
        local grupo = { indice = i, rotulo = g.displayLabel, ativo = g.enabled ~= false, gemas = {} }
        for _, gem in ipairs(g.gemList) do
          local ge = gem.gemData and gem.gemData.grantedEffect
          table.insert(grupo.gemas, { nome = gem.nameSpec, nivel = gem.level, qualidade = gem.quality,
            suporte = ge and ge.support or false, ativa = gem.enabled ~= false })
        end
        table.insert(out.gemas, grupo)
      end
      for nome, slot in pairs(build.itemsTab.slots) do
        local it = build.itemsTab.items[slot.selItemId]
        if it and not slot.nodeId then
          table.insert(out.itens, { slot = nome, nome = it.name, base = it.baseName, raridade = it.rarity,
            texto = it:BuildRaw(), nivelReq = it.requirements and it.requirements.level or 0 })
        end
      end
      for id, n in pairs(build.spec.allocNodes) do
        table.insert(out.arvore, { id = id, nome = n.dn, notavel = (n.type == "Notable" or n.type == "Keystone"),
          ascendencia = n.ascendancyName })
      end
      out.nivel = build.characterLevel
      out.classe = build.spec.curClassName
      out.ascendencia = build.spec.curAscendClassName
      return dk.encode(out)""")
    return json.loads(dados)


def medir(p, chaves=STATS):
    p.recalcular()
    out = p.stats(chaves)
    return {k: (round(v, 1) if isinstance(v, float) else v) for k, v in out.items() if v is not None}


def ranking_skills(p):
    lista = []
    n = p.lua_eval("return #build.skillsTab.socketGroupList")
    for i in range(1, n + 1):
        p.lua_eval(f"build.mainSocketGroup={i}; build.buildFlag=true; runCallback('OnFrame')")
        lab = p.lua_eval(f"return build.skillsTab.socketGroupList[{i}].displayLabel")
        dps = p.lua_eval("return build.calcsTab.mainOutput.TotalDPS") or 0
        if dps and lab:
            lista.append({"nome": lab, "dps": round(dps), "grupo": i})
    lista.sort(key=lambda x: -x["dps"])
    if lista:
        p.lua_eval(f"build.mainSocketGroup={lista[0]['grupo']}; build.buildFlag=true; runCallback('OnFrame')")
    return lista


def avisos(stats, ato):
    out = []
    for a in ("Str", "Dex", "Int"):
        if stats.get("Req" + a) and stats.get(a) is not None and stats["Req" + a] > stats[a]:
            out.append({"tipo": "atributo", "texto": f"{a} {stats[a]} abaixo do exigido ({stats['Req'+a]}): algum item ou gema para de funcionar"})
    for k, nome in (("FireResist", "fogo"), ("ColdResist", "gelo"), ("LightningResist", "raio")):
        if stats.get(k) is not None and stats[k] < 75:
            out.append({"tipo": "resistencia", "texto": f"Resistência a {nome} em {stats[k]}% (meta 75%, já com a penalidade do {'endgame' if ato == 7 else 'Ato ' + str(ato)})"})
    if stats.get("SpiritUnreserved") is not None and stats["SpiritUnreserved"] < 0:
        out.append({"tipo": "spirit", "texto": f"Faltam {abs(stats['SpiritUnreserved'])} de Spirit no PoB (o PoB não conta o Spirit de missões)"})
    return out


# ---------------------------------------------------------------- comandos
def cmd_listar(args):
    tok = token()
    chars = json.loads(api_get("/character/poe2", tok))["characters"]
    return {"ok": True, "personagens": [{"nome": c["name"], "classe": c.get("class"), "nivel": c.get("level"),
                                          "liga": c.get("league")} for c in chars]}


def cmd_sync(args):
    nome = valor(args, "--nome")
    ato = int(valor(args, "--ato") or 0)
    # Servidor da GGG fora do ar (manutenção)? Cai para o último personagem salvo no PoB,
    # avisando que os dados são os do último Sync que funcionou.
    offline = None
    alvo_nome = nome
    char_json = None
    try:
        tok = token()
        chars = json.loads(api_get("/character/poe2", tok))["characters"]
        alvo = escolher(chars, nome)
        alvo_nome = alvo["name"]
        time.sleep(1)
        char_json = api_get("/character/poe2/" + urllib.parse.quote(alvo_nome), tok)
        nivel = json.loads(char_json)["character"].get("level", 1)
        liga_alvo = alvo.get("league")
    except (urllib.error.HTTPError, urllib.error.URLError, Erro) as e:
        if isinstance(e, Erro) and e.codigo in ("POB_NAO_ACHADO", "LOGIN_PERDIDO", "PERSONAGEM"):
            raise
        if not alvo_nome or not os.path.exists(os.path.join(POB, "Builds", alvo_nome + ".xml")):
            raise
        cod = getattr(e, "code", None)
        offline = "em manutenção" if cod == 503 else f"fora do ar ({cod or e})"
        nivel = None
        liga_alvo = None

    destino = os.path.join(POB, "Builds", alvo_nome + ".xml")
    p = PoB()
    if os.path.exists(destino):
        shutil.copy2(destino, destino + ".bak")
        p.carregar_xml(open(destino, encoding="utf-8").read(), alvo_nome)
    else:
        p.lua_eval("newBuild()")
    if char_json:
        p.importar_json(char_json)
    if nivel is None:
        nivel = int(p.lua_eval("return build.characterLevel") or 1)
    if not ato:
        ato = next((a for lim, a in ((15, 1), (31, 2), (45, 3), (53, 4), (60, 5), (64, 6)) if nivel <= lim), 7)
    p.lua_eval(f"build.configTab.input.resistancePenalty = {PENALIDADE[ato]}; build.configTab:BuildModList()")
    p.recalcular()
    skills = ranking_skills(p)
    stats = medir(p)
    # o PoB não conta Spirit de missões (ex.: +30 do Ato 1, +30 do Ato 3): o Quimera soma o que o jogador informou
    extra = int(valor(args, "--spirit-extra") or 0)
    if extra and "SpiritUnreserved" in stats:
        stats["SpiritUnreserved"] += extra
        stats["Spirit"] = (stats.get("Spirit") or 0) + extra
        stats["SpiritMissoes"] = extra
    with open(destino, "w", encoding="utf-8") as f:
        f.write(p.salvar_xml())
    b = ler_build(p)
    avs = avisos(stats, ato)
    if offline:
        avs.insert(0, {"tipo": "offline", "texto": f"Servidor da GGG {offline}: mostrando o último Sync salvo. Vou atualizar sozinho quando voltar."})
    return {
        "ok": True, "quando": int(time.time()), "offline": bool(offline), "personagem": alvo_nome, "liga": liga_alvo,
        "nivel": nivel, "classe": b.get("classe"), "ascendencia": b.get("ascendencia"),
        "ato": ato, "penalidade": PENALIDADE[ato], "skills": skills, "stats": stats,
        "gemaNivelMax": nivel_max_gema(p, nivel), "gemas": b["gemas"], "itens": b["itens"],
        "arvore": b["arvore"], "avisos": avs, "arquivoPob": destino,
    }


def _carregar_atual(p, nome):
    arq = os.path.join(POB, "Builds", nome + ".xml")
    if not os.path.exists(arq):
        raise Erro("SEM_SYNC", "Faça um Sync primeiro.")
    xml = open(arq, encoding="utf-8").read()
    p.carregar_xml(xml, nome)
    return xml


CH_SIM = ["TotalDPS", "Life", "EnergyShield", "Evasion", "Spirit", "SpiritUnreserved", "FireResist", "ColdResist", "LightningResist",
          "ChaosResist", "Str", "Dex", "Int", "ReqStr", "ReqDex", "ReqInt",
          "FireResistOverCap", "ColdResistOverCap", "LightningResistOverCap", "TotalEHP", "EffectiveMovementSpeedMod"]
ELEM = {"FireResist": "fogo", "ColdResist": "gelo", "LightningResist": "raio"}


def _bruta(st, k):
    """Resistência sem o teto de 75%: o que sobra acima do teto conta para trocar item sem perder o cap."""
    return (st.get(k) or 0) + (st.get(k + "OverCap") or 0)


def _comparar(base, s):
    def cap(v):
        return min(v or 0, 75)
    delta = {k: round((s.get(k) or 0) - (base.get(k) or 0), 1) for k in CH_SIM if not k.startswith("Req")}
    dps_pct = round(100 * ((s.get("TotalDPS") or 0) / (base.get("TotalDPS") or 1) - 1), 1)
    dres = sum(cap(s.get(k)) - cap(base.get(k)) for k in ("FireResist", "ColdResist", "LightningResist"))
    falta = [f"{a} {round(s.get(a) or 0)} < {round(s['Req'+a])}" for a in ("Str", "Dex", "Int")
             if s.get("Req" + a) and s["Req" + a] > (s.get(a) or 0) and not (base.get("Req" + a, 0) > (base.get(a) or 0))]
    # Hardcore: perder resistência abaixo de 75% pesa o dobro de ganhar
    nota = (2 * dres if dres >= 0 else 4 * dres) + delta["Life"] + 0.5 * delta["EnergyShield"] + 2 * dps_pct + 0.3 * min(delta["ChaosResist"], 30) \
        - (40 if falta else 0)
    # Regras duras do Hardcore: nada que derrube resistência abaixo de 75% ou desligue aura
    bloqueio = []
    for k, n in ELEM.items():
        if cap(s.get(k)) < cap(base.get(k)):
            bloqueio.append(f"resistência a {n} cai para {round(s.get(k) or 0)}%")
    # quanto cada resistência muda sem o teto (a compra soma isso para ver se o conjunto mantém 75%)
    dres_bruta = {k: round(_bruta(s, k) - _bruta(base, k), 1) for k in ELEM}
    livre_antes = (base.get("SpiritUnreserved") or 0) + SPIRIT_EXTRA  # o PoB não conta o Spirit de missões
    livre_depois = (s.get("SpiritUnreserved") or 0) + SPIRIT_EXTRA
    if livre_depois < 0 <= livre_antes:
        bloqueio.append(f"Spirit fica negativo ({round(livre_depois)}): uma aura desliga")
    spirit_cai = any(b.startswith("Spirit") for b in bloqueio)
    if bloqueio:
        nota -= 1000
    # nota sem a punição de resistência: a compra usa quando outro item do conjunto repõe o que este tira
    nota_livre = 2 * max(dres, 0) + delta["Life"] + 0.5 * delta["EnergyShield"] + 2 * dps_pct + 0.3 * min(delta["ChaosResist"], 30) \
        - (40 if falta else 0) - (1000 if spirit_cai else 0)
    return {"delta": delta, "dpsPct": dps_pct, "resGanhaAte75": round(dres, 1), "faltaAtributo": falta,
            "bloqueio": bloqueio, "nota": round(nota, 1), "notaLivre": round(nota_livre, 1), "resBruta": dres_bruta,
            "sobra": {k: base.get(k + "OverCap") or 0 for k in ELEM}, "depois": {k: s.get(k) for k in CH_SIM}}


def _slots_para(slot):
    return ["Ring 1", "Ring 2"] if slot == "Ring" else [slot]


def cmd_simular(args):
    """Item copiado do jogo (Ctrl+C) → simula no slot certo e compara."""
    nome, slot, arq = valor(args, "--nome"), valor(args, "--slot"), valor(args, "--texto")
    texto = open(arq, encoding="utf-8").read()
    p = PoB()
    xml = _carregar_atual(p, nome)
    base = medir(p, CH_SIM)
    melhor = None
    for sl in _slots_para(slot):
        p.carregar_xml(xml, nome)
        p.lua.globals()._raw = texto
        ok = p.lua_eval(f"""
          local item = new("Item"):Item(_raw)
          if not item.base then return false end
          build.itemsTab:AddItem(item, true)
          build.itemsTab.slots["{sl}"]:SetSelItemId(item.id)
          build.buildFlag = true
          return true""")
        if not ok:
            raise Erro("ITEM", "O PoB não reconheceu esse item.")
        r = _comparar(base, medir(p, CH_SIM))
        r["slot"] = sl
        if melhor is None or r["nota"] > melhor["nota"]:
            melhor = r
    melhor["antes"] = {k: base.get(k) for k in CH_SIM}
    return {"ok": True, **melhor}


def limpar_trade(item):
    """Item do mercado → formato da API de personagem (texto puro), como o import do PoB espera."""
    def txt(m):
        s = m if isinstance(m, str) else (m.get("description") or "")
        s = re.sub(r"\[([^\]|]+)\|([^\]]+)\]", r"\2", s)
        return re.sub(r"\[([^\]|]+)\]", r"\1", s)
    for k in ("enchantMods", "runeMods", "implicitMods", "explicitMods", "craftedMods",
              "fracturedMods", "desecratedMods", "utilityMods"):
        if isinstance(item.get(k), list):
            item[k] = [txt(m) for m in item[k]]
    return item


def cmd_simular_lote(args):
    nome, slot, arq = valor(args, "--nome"), valor(args, "--slot"), valor(args, "--json")
    itens = json.load(open(arq, encoding="utf-8"))
    p = PoB()
    xml = _carregar_atual(p, nome)
    base = medir(p, CH_SIM)
    out = []
    for idx, it in enumerate(itens):
        melhor = None
        for sl in _slots_para(slot):
            p.carregar_xml(xml, nome)
            p.lua.globals()._item = json.dumps(limpar_trade(dict(it.get("item", it))))
            try:
                p.lua_eval(f'local dk = require "dkjson"; build.importTab:ImportItem(dk.decode(_item), "{sl}")')
            except Exception:
                continue
            r = _comparar(base, medir(p, CH_SIM))
            r["slot"] = sl
            if melhor is None or r["nota"] > melhor["nota"]:
                melhor = r
        if melhor:
            melhor["indice"] = idx
            out.append(melhor)
    return {"ok": True, "antes": {k: base.get(k) for k in CH_SIM}, "resultados": out}


def cmd_combo(args):
    """Vários itens ao mesmo tempo (um por slot): o efeito somado da compra."""
    nome, arq = valor(args, "--nome"), valor(args, "--json")
    pedidos = json.load(open(arq, encoding="utf-8"))  # [{slot, item}]
    p = PoB()
    _carregar_atual(p, nome)
    base = medir(p, CH_SIM)
    for ped in pedidos:
        p.lua.globals()._item = json.dumps(limpar_trade(dict(ped["item"])))
        p.lua_eval(f'local dk = require "dkjson"; build.importTab:ImportItem(dk.decode(_item), "{ped["slot"]}")')
    r = _comparar(base, medir(p, CH_SIM))
    r["antes"] = {k: base.get(k) for k in CH_SIM}
    return {"ok": True, **r}


# ---------------------------------------------------------------- referência (build a seguir)
def _gemas_por_id():
    arq = os.path.join(POB, "Data", "Gems.lua")
    txt = open(arq, encoding="utf-8").read()
    mapa = {}
    # o planejador do jogo usa o "gameId" (ex.: SupportGemMartialTempoTwo), o PoB usa outra chave:
    # guarda os dois apontando para o nome que aparece no jogo
    for m in re.finditer(r'\["Metadata/Items/Gems?/(\w+)"\] = \{\s*name = "([^"]+)",\s*(?:baseTypeName = "[^"]*",\s*)?gameId = "[^"]*/(\w+)"', txt):
        mapa[m.group(1)] = m.group(2)
        mapa[m.group(3)] = m.group(2)
    return mapa


def _descricoes_gemas():
    """Nome da gema → descrição oficial (vem dos dados do PoB, em inglês como no jogo)."""
    out = {}
    for arq in glob.glob(os.path.join(POB, "Data", "Skills", "*.lua")):
        txt = open(arq, encoding="utf-8").read()
        for m in re.finditer(r'\n\tname = "([^"]+)",\n(?:\t[^\n]*\n){0,4}?\tdescription = "((?:[^"\\]|\\.)*)"', txt):
            out.setdefault(m.group(1).lower(), m.group(2).replace('\\n', ' '))
    return out


def _nos_da_arvore():
    arq = os.path.join(POB, "TreeData", "1_0", "tree.lua")
    nos, cur = {}, None
    for ln in open(arq, encoding="utf-8"):
        m = re.match(r'^\t\t\[(\d+)\]=\{$', ln.rstrip("\n"))
        if m:
            cur = {"id": int(m.group(1))}
            nos[cur["id"]] = cur
            continue
        if cur is None:
            continue
        m = re.match(r'^\t\t\t(name|ascendancyName|stringId)="(.*)",?$', ln.rstrip("\n"))
        if m:
            cur[m.group(1)] = m.group(2)
        elif re.match(r'^\t\t\t(isNotable|isKeystone)=true', ln):
            cur["notavel"] = True
        elif re.match(r'^\t\t\tstats=\{', ln):
            cur["_stats"] = True
            cur["stats"] = []
        elif cur.get("_stats"):
            m2 = re.match(r'^\t\t\t\t(?:\[\d+\]=)?"(.*)",?$', ln.rstrip("\n"))
            if m2:
                cur["stats"].append(m2.group(1).replace("\\n", " "))
            else:
                cur["_stats"] = False
    return nos


def _faixa(titulo):
    t = titulo.lower()
    m = re.search(r"(\d+)\s*[-–]\s*(\d+)", t)
    if m:
        return int(m.group(1)), int(m.group(2))
    m = re.search(r"(\d+)\s*\+", t)
    if m:
        return int(m.group(1)), 100
    if "early" in t:
        return 1, 100
    m = re.search(r"(?:lvl|level|nível|nivel)\s*(\d+)", t)
    if m:
        return int(m.group(1)), 100
    return None, None


def _fase_planner(d, gemas, nos, por_sid):
    nome = d.get("name") or "?"
    nmin, nmax = _faixa(nome)
    skills = []
    for s in d.get("skills", []):
        sid = s["id"].split("/")[-1]
        skills.append({
            "nome": gemas.get(sid, sid), "desdeNivel": (s.get("level_interval") or [1])[0],
            "suportes": [gemas.get(x["id"].split("/")[-1], x["id"].split("/")[-1]) for x in s.get("support_skills", [])],
        })
    itens = []
    for it in d.get("inventory_slots", []):
        linhas = (it.get("additional_text") or "").split("\n")
        itens.append({"slot": SLOT_DO_PLANEJADOR.get(it.get("inventory_id"), it.get("inventory_id")), "base": linhas[0] if linhas else "",
                      "mods": [re.sub(r"^\d+\.\s*", "", x) for x in linhas[1:] if x.strip()],
                      "desdeNivel": (it.get("level_interval") or [1])[0]})
    passivas = []
    for x in d.get("passives", []):
        nid = por_sid.get(x["id"])
        n = nos.get(nid, {})
        passivas.append({"id": nid, "sid": x["id"], "nome": n.get("name", x["id"]), "notavel": bool(n.get("notavel")),
                         "ascendencia": n.get("ascendancyName")})
    return {"titulo": nome, "nivelMin": nmin, "nivelMax": nmax, "skills": skills, "itens": itens, "passivas": passivas}


def _codigo_pob(alvo):
    """Link do pobb.in / código do PoB → XML."""
    alvo = alvo.strip()
    m = re.match(r"https?://pobb\.in/(?:u/[^/]+/)?([\w-]+)", alvo)
    if m:
        req = urllib.request.Request(f"https://pobb.in/{m.group(1)}/raw", headers={"User-Agent": "Mozilla/5.0 (quimera)"})
        alvo = urllib.request.urlopen(req, timeout=30).read().decode("utf-8").strip()
    elif alvo.startswith("http"):
        raise Erro("LINK", "Por enquanto aceito link do pobb.in, código do PoB ou arquivos .build do planejador do jogo.")
    dado = base64.urlsafe_b64decode(alvo + "=" * (-len(alvo) % 4))
    return zlib.decompress(dado).decode("utf-8")


def _fases_pob(xml, gemas_nome, nos):
    raiz = ET.fromstring(xml)
    specs = raiz.findall("./Tree/Spec")
    sets_sk = raiz.findall("./Skills/SkillSet") or [raiz.find("./Skills")]
    itens_raw = {i.get("id"): (i.text or "") for i in raiz.findall("./Items/Item")}
    sets_it = raiz.findall("./Items/ItemSet")
    fases = []
    for i, spec in enumerate(specs):
        titulo = spec.get("title") or f"Fase {i + 1}"
        nmin, nmax = _faixa(titulo)
        sk = sets_sk[min(i, len(sets_sk) - 1)] if sets_sk and sets_sk[0] is not None else None
        skills = []
        for s in (sk.findall("./Skill") if sk is not None else []):
            gs = s.findall("./Gem")
            ativas = [g for g in gs if "Support" not in (g.get("gemId") or "")]
            if not ativas:
                continue
            skills.append({"nome": ativas[0].get("nameSpec"), "desdeNivel": nmin or 1,
                           "suportes": [g.get("nameSpec") for g in gs if "Support" in (g.get("gemId") or "")]})
        itens = []
        iset = sets_it[min(i, len(sets_it) - 1)] if sets_it else None
        for sl in (iset.findall("./Slot") if iset is not None else []):
            raw = itens_raw.get(sl.get("itemId"), "")
            linhas = [x.strip() for x in raw.strip().split("\n") if x.strip()]
            if not linhas:
                continue
            mods = [x for x in linhas if not re.match(r"^(Rarity|Unique ID|Item Level|LevelReq|Implicits|Quality|Sockets|Rune|Prefix|Suffix|Crafted|Selected|Has Alt)", x) and not x.startswith("{")]
            itens.append({"slot": sl.get("name"), "base": linhas[2] if len(linhas) > 2 else linhas[-1], "mods": mods[2:8], "desdeNivel": nmin or 1})
        ids = [int(x) for x in (spec.get("nodes") or "").split(",") if x.strip().isdigit()]
        passivas = [{"id": n, "nome": nos.get(n, {}).get("name", str(n)), "notavel": bool(nos.get(n, {}).get("notavel")),
                     "ascendencia": nos.get(n, {}).get("ascendancyName")} for n in ids]
        fases.append({"titulo": titulo, "nivelMin": nmin, "nivelMax": nmax, "skills": skills, "itens": itens, "passivas": passivas})
    return fases


def cmd_importar(args):
    alvos = [a for a in args if not a.startswith("--")]
    if not alvos:
        raise Erro("IMPORTAR", "Cole um link, um código do PoB ou escolha arquivos .build.")
    gemas = _gemas_por_id()
    nos = _nos_da_arvore()
    por_sid = {n["stringId"]: i for i, n in nos.items() if n.get("stringId")}
    arquivos = []
    for a in alvos:
        if os.path.isdir(a):
            arquivos += sorted(glob.glob(os.path.join(a, "*.build")))
        elif os.path.isfile(a):
            arquivos.append(a)
    fases, nome, autor, link = [], None, None, None
    if arquivos:
        for f in arquivos:
            d = json.load(open(f, encoding="utf-8-sig"))
            fases.append(_fase_planner(d, gemas, nos, por_sid))
            autor = autor or d.get("author")
            link = link or d.get("link")
        # "lvl 22-30 - [1.0] Ice Shot Deadeye Level.build" → "[1.0] Ice Shot Deadeye"
        partes = [re.sub(r"^.*? - ", "", os.path.splitext(os.path.basename(f))[0]) for f in arquivos]
        nome = os.path.commonprefix(partes).rstrip(" -")
        # a última palavra cortada no meio (o jogo encurta o nome do arquivo) sai fora
        if len(partes) > 1 and nome and not all(p[len(nome):len(nome) + 1] in ("", " ") for p in partes):
            nome = nome.rsplit(" ", 1)[0]
        nome = nome or partes[0]
        origem = "planejador do jogo (.build)"
    else:
        xml = _codigo_pob(alvos[0])
        fases = _fases_pob(xml, gemas, nos)
        raiz = ET.fromstring(xml).find("./Build")
        nome = f"{raiz.get('className', '')} {raiz.get('ascendClassName', '')}".strip() if raiz is not None else "Build do PoB"
        link = alvos[0] if alvos[0].startswith("http") else None
        origem = "Path of Building"
    if not fases:
        raise Erro("IMPORTAR", "Não achei nenhuma fase nessa build.")
    # o porquê de cada coisa: descrição oficial da gema e o que a passiva dá
    desc = _descricoes_gemas()
    for f in fases:
        for sk in f["skills"]:
            sk["descricao"] = desc.get((sk["nome"] or "").lower())
            sk["descSuportes"] = {n: desc.get((n or "").lower()) for n in sk["suportes"]}
        for ps in f["passivas"]:
            if ps.get("notavel") or ps.get("ascendencia"):
                ps["stats"] = (nos.get(ps["id"]) or {}).get("stats") or []
    # fases sem nível no título ficam na ordem em que vieram
    fases.sort(key=lambda f: (f["nivelMin"] is None, f["nivelMin"] or 0))
    ref = {"nome": nome, "autor": autor, "link": link, "origem": origem, "importadoEm": int(time.time()), "fases": fases}
    with open(os.path.join(DADOS, "referencia.json"), "w", encoding="utf-8") as f:
        json.dump(ref, f, ensure_ascii=False, indent=1)
    return {"ok": True, "referencia": ref}


# ---------------------------------------------------------------- entrada
def valor(args, chave):
    for i, a in enumerate(args):
        if a == chave and i + 1 < len(args):
            return args[i + 1]
        if a.startswith(chave + "="):
            return a.split("=", 1)[1]
    return None


COMANDOS = {"listar": cmd_listar, "sync": cmd_sync, "simular": cmd_simular, "simular-lote": cmd_simular_lote,
            "combo": cmd_combo, "importar": cmd_importar}


def main():
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")
    if len(sys.argv) < 2 or sys.argv[1] not in COMANDOS:
        responder({"ok": False, "codigo": "USO", "erro": "Comandos: " + ", ".join(COMANDOS)})
        return
    try:
        # o PoB imprime coisas no stdout: desvia para stderr para a última linha ser só o JSON
        real = sys.stdout
        sys.stdout = sys.stderr
        r = COMANDOS[sys.argv[1]](sys.argv[2:])
        sys.stdout = real
        responder(r)
    except Erro as e:
        sys.stdout = real
        responder({"ok": False, "codigo": e.codigo, "erro": str(e)})
    except urllib.error.HTTPError as e:
        sys.stdout = real
        codigo = "LIMITE" if e.code == 429 else "REDE"
        responder({"ok": False, "codigo": codigo, "erro": f"Servidor respondeu {e.code}" + (" (muitas consultas: espere uns minutos)" if e.code == 429 else "")})
    except Exception as e:
        sys.stdout = real
        responder({"ok": False, "codigo": "ERRO", "erro": f"{type(e).__name__}: {e}"})


if __name__ == "__main__":
    main()
