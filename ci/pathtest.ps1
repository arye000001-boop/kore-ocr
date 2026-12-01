$ErrorActionPreference = "Continue"
$he = Join-Path $env:RUNNER_TEMP "בדיקה עברית"
New-Item -ItemType Directory -Force $he | Out-Null
Copy-Item "dist\KoreOCR" "$he\KoreOCR" -Recurse -Force
$res = @()
foreach ($d in @("$PWD\dist\KoreOCR", "$he\KoreOCR")) {
  foreach ($m in @("abs", "")) {
    $env:KORE_ONEOCR_MODE = $m
    $out = Join-Path $env:RUNNER_TEMP ("o_" + [guid]::NewGuid().ToString("N") + ".txt")
    Start-Process -Wait -FilePath "$d\kore-ocr.exe" -ArgumentList '--selftest', "$PWD\test.png", $out
    $t = if (Test-Path $out) { (Get-Content $out -Raw -Encoding UTF8).Trim() } else { "NO-OUTPUT" }
    $how = if (Test-Path "$out.how") { (Get-Content "$out.how" -Raw).Trim() } else { "-" }
    $kind = if ($d -like "*בדיקה*") { "HEBREW-PATH" } else { "ascii-path" }
    $res += "$kind mode=[$m] how=[$how] -> $t"
  }
}
$env:KORE_ONEOCR_MODE = ""
Write-Output ($res -join " || ")
"::notice title=pathtest::" + ($res -join " || ").Replace("`r","").Replace("`n"," ")
