' Abre o Quimera sem janela de terminal. Depois aperte Shift+Espaço dentro do jogo.
Set sh = CreateObject("WScript.Shell")
pasta = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = pasta
sh.Run """" & pasta & "\node_modules\electron\dist\electron.exe"" """ & pasta & """", 0, False
