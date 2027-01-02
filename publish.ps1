#requires -Version 5.1
param(
    [string]$Message,          # skip prompt: pwsh publish.ps1 -Message "foo"
    [switch]$Yes,              # auto-confirm push
    [switch]$DryRun            # show what would happen, don't commit/push
)

$ErrorActionPreference = "Stop"

function Write-Step { param($m) Write-Host "▶ $m" -ForegroundColor Cyan }
function Write-Ok   { param($m) Write-Host "✔ $m" -ForegroundColor Green }
function Write-Warn { param($m) Write-Host "⚠ $m" -ForegroundColor Yellow }
function Write-Fail { param($m) Write-Host "✘ $m" -ForegroundColor Red }

# --- Pre-flight checks -------------------------------------------------
if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    throw "python not found in PATH"
}
if (-not (Test-Path .git)) {
    throw "Not a git repository (run from repo root)"
}

$branch = (git rev-parse --abbrev-ref HEAD).Trim()
if ($branch -eq "HEAD") {
    throw "Detached HEAD — checkout a branch before publishing"
}
Write-Host "Branch: " -NoNewline; Write-Host $branch -ForegroundColor Magenta

# --- Export ------------------------------------------------------------
Write-Step "Exporting library..."
python export.py
if ($LASTEXITCODE -ne 0) { throw "export.py failed (exit $LASTEXITCODE)" }
Write-Ok "Export complete"

# --- Stage & detect changes -------------------------------------------
Write-Step "Staging public/..."
git add -A
if ($LASTEXITCODE -ne 0) { throw "git add failed" }

git diff --cached --quiet
if ($LASTEXITCODE -eq 0) {
    Write-Warn "No changes to publish."
    exit 0
}

# Show what's being committed so a bad export doesn't sneak through
Write-Host ""
git diff --cached --stat | ForEach-Object { Write-Host "  $_" -ForegroundColor DarkGray }
Write-Host ""

# --- Commit message ----------------------------------------------------
$defaultMsg = "Update library $(Get-Date -Format 'yyyy-MM-dd HH:mm')"
if (-not $Message) {
    $Message = Read-Host "Commit message (Enter for: '$defaultMsg')"
}
$Message = $Message.Trim()
if ([string]::IsNullOrWhiteSpace($Message)) { $Message = $defaultMsg }

if ($DryRun) {
    Write-Warn "Dry run — would commit with message: '$Message' and push to '$branch'"
    exit 0
}

# --- Commit & push -----------------------------------------------------
Write-Step "Committing..."
git commit -m $Message
if ($LASTEXITCODE -ne 0) { throw "git commit failed (pre-commit hook?)" }

if (-not $Yes) {
    $confirm = Read-Host "Push to '$branch'? [Y/n]"
    if ($confirm -match '^[Nn]') { Write-Warn "Aborted (commit kept locally)."; exit 1 }
}

Write-Step "Pushing to '$branch'..."
git push
if ($LASTEXITCODE -ne 0) { throw "git push failed (rejected/upstream missing?)" }

Write-Ok "Pushed. GitHub Actions will deploy in ~30-60s."