# Windows build. Run from this folder:  powershell -ExecutionPolicy Bypass -File build.ps1
$ErrorActionPreference = "Stop"
function Check { if ($LASTEXITCODE -ne 0) { throw "Build step failed" } }

Push-Location frontend
try { npm install; Check; npm run build; Check } finally { Pop-Location }
go mod tidy; Check
go build -tags production -trimpath -ldflags "-s -w -H windowsgui" -o bin/ideator.exe .; Check
Write-Host "Built bin\ideator.exe"
