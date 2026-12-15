param(
  [string]$SrcDir = "",
  [string]$OutDir = "",
  [string]$WorkDir = "",
  [string]$VersionName = "1.2.0"
)
$ErrorActionPreference = 'Stop'

$base = "$env:LOCALAPPDATA\CrankoBuildTools"
$jdk = if (Test-Path "$base\jdk17\bin\javac.exe") { "$base\jdk17" } elseif ($env:JAVA_HOME -and (Test-Path "$env:JAVA_HOME\bin\javac.exe")) { $env:JAVA_HOME } else { "" }
$sdk = if (Test-Path "$base\android-sdk\platforms\android-34\android.jar") { "$base\android-sdk" } elseif ($env:ANDROID_HOME -and (Test-Path "$env:ANDROID_HOME\platforms\android-34\android.jar")) { $env:ANDROID_HOME } else { "" }

if (-not $jdk) { throw "JDK 17 (javac.exe) nao encontrado em $base\jdk17 nem em JAVA_HOME." }
if (-not $sdk) { throw "Android SDK (android-34) nao encontrado em $base\android-sdk nem em ANDROID_HOME." }

$bt = Get-ChildItem "$sdk\build-tools" -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1 -ExpandProperty FullName
$plat = "$sdk\platforms\android-34\android.jar"
if (-not $bt -or -not (Test-Path "$bt\aapt2.exe")) { throw "Android Build-Tools (aapt2.exe) nao encontrado em $sdk\build-tools." }

$env:JAVA_HOME = $jdk
$env:PATH = "$jdk\bin;$env:PATH"

$root = if ($SrcDir) { $SrcDir } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$build = if ($WorkDir) { $WorkDir } else { Join-Path $env:TEMP ("cranko-cam-build-" + [System.Diagnostics.Process]::GetCurrentProcess().Id) }
$dest = if ($OutDir) { $OutDir } else { Join-Path (Split-Path -Parent $root) "vendor\android-cam" }

if (Test-Path $build) { Remove-Item $build -Recurse -Force -ErrorAction SilentlyContinue }
New-Item -ItemType Directory -Force -Path "$build\obj", "$build\dex", "$build\res_flat", $dest | Out-Null

Write-Output "STEP 1/5 Compilando icone e empacotando manifesto (aapt2)..."
$resDir = Join-Path $root "res"
$linkArgs = @('link', '-o', "$build\unsigned.apk", '-I', $plat, '--manifest', "$root\AndroidManifest.xml", '--min-sdk-version', '26', '--target-sdk-version', '34', '--auto-add-overlay')
if (Test-Path $resDir) {
  & "$bt\aapt2.exe" compile --dir $resDir -o "$build\res_flat\resources.zip"
  if ($LASTEXITCODE -ne 0) { throw "aapt2 compile falhou (codigo $LASTEXITCODE)" }
  $linkArgs += "$build\res_flat\resources.zip"
}
& "$bt\aapt2.exe" @linkArgs
if ($LASTEXITCODE -ne 0) { throw "aapt2 link falhou (codigo $LASTEXITCODE)" }

Write-Output "STEP 2/5 Compilando codigo-fonte Java em UTF-8 (javac)..."
$sources = Get-ChildItem "$root\src" -Recurse -Filter *.java | ForEach-Object { $_.FullName }
if (-not $sources) { throw "Nenhum arquivo .java encontrado em $root\src" }
& "$jdk\bin\javac.exe" -encoding UTF-8 -source 11 -target 11 -classpath $plat -d "$build\obj" $sources
if ($LASTEXITCODE -ne 0) { throw "javac falhou (codigo $LASTEXITCODE)" }

Write-Output "STEP 3/5 Convertendo bytecode para Android DEX (d8)..."
$classes = Get-ChildItem "$build\obj" -Recurse -Filter *.class | ForEach-Object { $_.FullName }
& "$bt\d8.bat" --min-api 26 --lib $plat --output "$build\dex" $classes
if ($LASTEXITCODE -ne 0) { throw "d8 falhou (codigo $LASTEXITCODE)" }

Push-Location "$build\dex"
& "$jdk\bin\jar.exe" uf "$build\unsigned.apk" classes.dex
Pop-Location
if ($LASTEXITCODE -ne 0) { throw "jar uf falhou (codigo $LASTEXITCODE)" }

Write-Output "STEP 4/5 Alinhando APK para instalacao Android (zipalign)..."
& "$bt\zipalign.exe" -f -p 4 "$build\unsigned.apk" "$build\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "zipalign falhou (codigo $LASTEXITCODE)" }

Write-Output "STEP 5/5 Assinando e verificando APK (apksigner)..."
New-Item -ItemType Directory -Force -Path $base | Out-Null
$ks = Join-Path $base "cranko-cam.keystore"
$ksPassFile = Join-Path $base "cranko-cam.pass"
$ksPass = $env:CRANKO_KS_PASS
if (-not $ksPass -and (Test-Path $ksPassFile)) {
  $ksPass = (Get-Content -Raw -Path $ksPassFile).Trim()
}
if (-not $ksPass) {
  if (Test-Path $ks) {
    throw "Keystore existente em $ks sem senha configurada. Defina a variavel de ambiente CRANKO_KS_PASS ou crie $ksPassFile."
  }
  $ksPass = [System.Guid]::NewGuid().ToString("N")
  Set-Content -Path $ksPassFile -Value $ksPass -NoNewline -Encoding ASCII
}
if (-not (Test-Path $ks)) {
  & "$jdk\bin\keytool.exe" -genkeypair -keystore $ks -alias crankocam -keyalg RSA -keysize 2048 -validity 10000 -storepass $ksPass -keypass $ksPass -dname "CN=Cranko Enterprise, O=CrankosEnterprise, C=BR"
  if ($LASTEXITCODE -ne 0) { throw "keytool falhou (codigo $LASTEXITCODE)" }
}

$apkName = "CrankoCam-$VersionName.apk"
$finalApk = Join-Path $dest $apkName
& "$bt\apksigner.bat" sign --ks $ks --ks-key-alias crankocam --ks-pass "pass:$ksPass" --key-pass "pass:$ksPass" --out $finalApk "$build\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "apksigner sign falhou (codigo $LASTEXITCODE)" }

& "$bt\apksigner.bat" verify $finalApk
if ($LASTEXITCODE -ne 0) { throw "apksigner verify falhou (codigo $LASTEXITCODE)" }

Remove-Item $build -Recurse -Force -ErrorAction SilentlyContinue
$item = Get-Item $finalApk
Write-Output ("DONE " + $item.FullName + "|" + $item.Length + "|" + $VersionName)
