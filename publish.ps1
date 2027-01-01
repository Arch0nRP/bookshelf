$ErrorActionPreference = "Stop"

Write-Host "Exporting library..." -ForegroundColor Cyan
python export.py
if ($LASTEXITCODE -ne 0) { throw "export.py failed" }

Write-Host "Staging public/..." -ForegroundColor Cyan
git add -A

git diff --cached --quiet
if ($LASTEXITCODE -eq 0) {
    Write-Host "No changes to publish." -ForegroundColor Yellow
    exit 0
}

$msg = Read-Host "Enter commit message (press Enter for default)"
if ([string]::IsNullOrWhiteSpace($msg)) {
    $msg = "Update library $(Get-Date -Format 'yyyy-MM-dd HH:mm')"
}

git commit -m $msg
git push
Write-Host "Pushed. GitHub Actions will deploy in ~30-60s." -ForegroundColor Green
