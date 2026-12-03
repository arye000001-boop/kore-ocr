$ErrorActionPreference = "Continue"
$base = $env:RUNNER_TEMP
$dirs = @{ "ascii" = "$PWD\dist\KoreOCR" }
foreach ($n in @("café", "עברית")) { $d = Join-Path $base $n; New-Item -ItemType Directory -Force $d | Out-Null; Copy-Item "dist\KoreOCR" "$d\KoreOCR" -Recurse -Force; $dirs[$n] = "$d\KoreOCR" }
$res = @()
foreach ($k in $dirs.Keys) {
  foreach ($m in @("utf8", "ansi", "short", "junction", "copy", "")) {
    $env:KORE_ONEOCR_MODE = $m
    $out = Join-Path $base ("o_" + [guid]::NewGuid().ToString("N") + ".txt")
    Start-Process -Wait -FilePath "$($dirs[$k])\kore-ocr.exe" -ArgumentList '--selftest', "$PWD\test.png", $out
    $t = if (Test-Path $out) { (Get-Content $out -Raw -Encoding UTF8).Trim() } else { "NO-OUTPUT" }
    $how = if (Test-Path "$out.how") { (Get-Content "$out.how" -Raw).Trim() } else { "-" }
    $okc = if ($t -like "*שלום*") { "OK" } else { "FAIL" }
    $mm = if ($m -eq "") { "auto" } else { $m }
    $err = if ($okc -eq "FAIL") { " [" + $t.Substring(0, [Math]::Min(150, $t.Length)).Replace("`n"," ") + "]" } else { "" }
    $res += "$k/$mm=$okc($how)$err"
  }
}
$env:KORE_ONEOCR_MODE = ""
"::notice title=pathtest::" + ($res -join " ; ")
