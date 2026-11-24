' ตัวเรียก warm.ps1 แบบไม่เด้งหน้าต่าง
' ถ้าให้ Task Scheduler เรียก powershell.exe ตรง ๆ จะมีหน้าต่างดำแวบขึ้นมาทุก 2 นาที ซึ่งกวนมาก
' เรียกผ่าน wscript แล้วสั่ง window style = 0 คือซ่อนสนิท ไม่ต้องเก็บรหัสผ่านไว้ในระบบ
Dim sh, here
Set sh = CreateObject("WScript.Shell")
here = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.Run "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File """ & here & "\warm.ps1""", 0, False
