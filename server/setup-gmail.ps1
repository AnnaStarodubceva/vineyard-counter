$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
Add-Type -AssemblyName System.Security
$address = (Get-Content .env | Where-Object { $_ -match '^SMTP_USER=' }) -replace '^SMTP_USER=', ''
if ($address -notmatch '^[a-z0-9.]+@gmail\.com$') { throw 'Проверьте адрес Gmail в .env' }
Write-Host "VineaVision — $address"
Write-Host "Введите только пароль приложения Google. Ввод скрыт."
$secret = Read-Host 'Пароль приложения' -AsSecureString
try {
  $env:SMTP_PASS = ([Net.NetworkCredential]::new('', $secret).Password -replace '\s','')
  if ($env:SMTP_PASS -notmatch '^[a-zA-Z0-9]{16}$') { throw 'Нужен пароль приложения из 16 символов.' }
  $env:SMTP_USER = $address
  $env:SMTP_HOST = 'smtp.gmail.com'
  $env:SMTP_PORT = '465'
  node server/check-mail.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Проверьте адрес и пароль приложения. Настройки не сохранены.' }
  $bytes = [Text.Encoding]::ASCII.GetBytes($env:SMTP_PASS)
  $encrypted = [Security.Cryptography.ProtectedData]::Protect($bytes,$null,'CurrentUser')
  [Convert]::ToBase64String($encrypted) | Set-Content -LiteralPath data/gmail.dpapi -Encoding ASCII
  Write-Host 'Подключение сохранено для текущего пользователя Windows.'
} finally {
  Remove-Item Env:SMTP_PASS -ErrorAction SilentlyContinue
  $secret.Dispose()
}
