param([ValidateSet('install','build','test','check','package','spike')][string]$Task = 'build')
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $projectRoot
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
$nodeExecutable = if (Test-Path '.spike/node.exe') { Join-Path $projectRoot '.spike/node.exe' } elseif ($nodeCommand) { $nodeCommand.Source } else { throw '請先安裝 Node.js 22 或以上版本。' }
$major = [int]((& $nodeExecutable --version) -replace '^v(\d+).*', '$1')
if ($major -lt 22) { throw '需要 Node.js 22 或以上版本。' }
$env:PATH = (Split-Path $nodeExecutable -Parent) + ';' + $env:PATH
$env:npm_config_cache = Join-Path $projectRoot '.npm-cache'
$npmCommand = Get-Command npm.cmd -ErrorAction Stop
$npmCli = Join-Path (Split-Path $npmCommand.Source -Parent) 'node_modules/npm/bin/npm-cli.js'
if ($Task -eq 'install') { & $nodeExecutable $npmCli ci --ignore-scripts --no-audit --no-fund }
else { & $nodeExecutable $npmCli run $Task }
exit $LASTEXITCODE
