// Sabe quando o PoE 2 está em primeiro plano (para os atalhos Ctrl+D/Ctrl+F só valerem no jogo)
// e copia o item sob o mouse com UM Ctrl+C por atalho apertado — o mesmo que o Exiled Exchange faz.
// Nada de automação além disso: uma tecla sua = uma ação.
const { spawn } = require("child_process");

const VIGIA = `
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class QW {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
}
"@
$ultimo = ""
while ($true) {
  $sb = New-Object System.Text.StringBuilder 256
  [void][QW]::GetWindowText([QW]::GetForegroundWindow(), $sb, 256)
  $t = $sb.ToString()
  if ($t -ne $ultimo) { [Console]::Out.WriteLine($t); [Console]::Out.Flush(); $ultimo = $t }
  Start-Sleep -Milliseconds 400
}`;

const COPIADOR = `
Add-Type -AssemblyName System.Windows.Forms
while (($l = [Console]::In.ReadLine()) -ne $null) {
  if ($l -eq "c") { [System.Windows.Forms.SendKeys]::SendWait("^c"); [Console]::Out.WriteLine("ok"); [Console]::Out.Flush() }
}`;

// O script vai codificado no argumento: assim a entrada padrão fica livre para os comandos ("c")
function powershell(script) {
  const codificado = Buffer.from(script, "utf16le").toString("base64");
  return spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", codificado], {
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
}

let vigia = null;
let copiador = null;
let esperandoCopia = null;

function iniciar(aoMudar) {
  vigia = powershell(VIGIA);
  let buf = "";
  vigia.stdout.on("data", (d) => {
    buf += d.toString("utf-8");
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const titulo = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      aoMudar(titulo, /^Path of Exile 2$/i.test(titulo));
    }
  });

  copiador = powershell(COPIADOR);
  copiador.stdout.on("data", () => {
    if (esperandoCopia) {
      esperandoCopia();
      esperandoCopia = null;
    }
  });
}

function copiarItem() {
  return new Promise((resolve) => {
    if (!copiador) return resolve();
    esperandoCopia = resolve;
    copiador.stdin.write("c\n");
    setTimeout(() => {
      if (esperandoCopia === resolve) {
        esperandoCopia = null;
        resolve();
      }
    }, 800);
  });
}

function parar() {
  for (const p of [vigia, copiador]) if (p) p.kill();
}

module.exports = { iniciar, copiarItem, parar };
