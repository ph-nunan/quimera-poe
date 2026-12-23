"""Roda o Path of Building PoE2 sem janela (headless) dentro do Python.

Uso interno do atualizar_pob.py. Lê o código do PoB instalado (sem alterar nada nele)
e grava as configurações do próprio PoB numa pasta separada (sandbox), para nunca
mexer no Settings.xml de verdade (onde fica o login).
"""
import os
import lupa.luajit21 as lupa

AQUI = os.path.dirname(os.path.abspath(__file__))
# Pasta do Path of Building PoE2 instalado. O Quimera passa pela variável QUIMERA_POB.
POB = os.environ.get("QUIMERA_POB") or os.path.join(os.path.expanduser("~"), "Documents", "PoE2", "Path of Building PoE2")
# Onde o PoB sem janela grava as configurações dele (nunca no Settings.xml de verdade).
SANDBOX = (os.environ.get("QUIMERA_SANDBOX") or os.path.join(AQUI, "sandbox")).replace("\\", "/")

LOADFILE_SHIM = r"""
local function ler(path)
  local f, err = io.open(path, "rb")
  if not f then return nil, err end
  local s = f:read("*a"); f:close()
  if s:sub(1, 3) == "\239\187\191" then s = s:sub(4) end
  if s:sub(1, 1) == "#" then s = "--" .. s end
  return s
end
function loadfile(path, ...)
  local s, err = ler(path)
  if not s then return nil, err end
  return loadstring(s, "@" .. path)
end
function dofile(path)
  local f = assert(loadfile(path))
  return f()
end
table.insert(package.loaders, 2, function(name)
  local p, err = package.searchpath(name, package.path)
  if not p then return "\n\t" .. tostring(err) end
  local f, e = loadfile(p)
  if not f then error(e) end
  return f
end)
"""

UTF8_SHIM = r"""
package.preload["lua-utf8"] = function()
  local u = {}
  for k, v in pairs(string) do u[k] = v end
  u.charpattern = "[\0-\x7F\xC2-\xFD][\x80-\xBF]*"
  return u
end
"""


class PoB:
    def __init__(self):
        os.chdir(POB)
        self.lua = lupa.LuaRuntime(unpack_returned_tuples=True)
        g = self.lua.globals()
        g.package.path = (
            AQUI.replace("\\", "/") + "/?.lua;"
            + "./?.lua;./lua/?.lua;./lua/?/init.lua;" + g.package.path
        )
        self.lua.execute(LOADFILE_SHIM)
        self.lua.execute(UTF8_SHIM)
        # Carrega as funções falsas de janela e depois sobrescreve os caminhos:
        # leitura do código = pasta do PoB; escrita de configurações = sandbox.
        self.lua.execute(f'dofile("{AQUI.replace(chr(92), "/")}/_SimpleGraphic.def.lua")')
        self.lua.execute(
            f'function GetScriptPath() return "{SANDBOX}" end '
            f'function GetRuntimePath() return "{SANDBOX}" end '
            f'function GetUserPath() return "{SANDBOX}" end '
            'function ConPrintf() end '
            'arg = {}'
        )
        wrapper = open(os.path.join(AQUI, "HeadlessWrapper.lua"), encoding="utf-8").read()
        if wrapper.startswith("#"):
            wrapper = wrapper.split("\n", 1)[1]
        wrapper = wrapper.replace('dofile("_SimpleGraphic.def.lua")', "")
        wrapper = wrapper.replace('print(__mainObject__.promptMsg)\n\tio.read("*l")', 'error(__mainObject__.promptMsg)')
        self.lua.execute(wrapper)

    def carregar_xml(self, xml_text, nome):
        self.lua.globals().loadBuildFromXML(xml_text, nome)

    def importar_json(self, char_json):
        """Importa itens, gemas e árvore do JSON da API, como o botão do PoB faz."""
        g = self.lua.globals()
        g._charjson = char_json
        self.lua.execute(
            """
            local dkjson = require "dkjson"
            local input = dkjson.decode(_charjson)
            input = input.character or input
            local c = build.importTab.controls
            c.charImportTreeClearJewels.state = true
            c.charImportItemsClearItems.state = true
            build.importTab:ImportPassiveTreeAndJewels(input)
            build.importTab:ImportItemsAndSkills(input)
            runCallback("OnFrame")
            """
        )

    def recalcular(self):
        self.lua.execute('build.buildFlag = true; runCallback("OnFrame")')

    def salvar_xml(self):
        return self.lua.execute("return build:SaveDB('x')")

    def stats(self, chaves):
        out = self.lua.globals().build.calcsTab.mainOutput
        return {k: out[k] for k in chaves}

    def lua_eval(self, code):
        return self.lua.execute(code)
