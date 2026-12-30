$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
Add-Type -AssemblyName System.Security
$address = (Get-Content .env | Where-Object { $_ -match '^SMTP_USER=' }) -replace '^SMTP_USER=', ''
if ($address -notmatch '^[a-z0-9.-]+@yandex\.ru$') { throw 'Проверьте адрес Яндекса в .env' }
Write-Host "VineaVision — $address"
Write-Host "Введите только пароль приложения Яндекса. Ввод скрыт."
$secret = Read-Host 'Пароль приложения' -AsSecureString
try {
  $env:SMTP_PASS = ([Net.NetworkCredential]::new('', $secret).Password -replace '\s','')
  if (!$env:SMTP_PASS) { throw 'Введите пароль приложения.' }
  $env:SMTP_USER = $address
  $env:SMTP_HOST = 'smtp.yandex.ru'
  $env:SMTP_PORT = '465'
  node server/check-mail.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Проверьте адрес и пароль приложения. Настройки не сохранены.' }
  $bytes = [Text.Encoding]::UTF8.GetBytes($env:SMTP_PASS)
  $encrypted = [Security.Cryptography.ProtectedData]::Protect($bytes,$null,'CurrentUser')
  [IO.Directory]::CreateDirectory((Join-Path $PWD "data")) | Out-Null
  [Convert]::ToBase64String($encrypted) | Set-Content -LiteralPath data/yandex.dpapi -Encoding ASCII
  Write-Host 'Подключение сохранено для текущего пользователя Windows.'
} finally {
  Remove-Item Env:SMTP_PASS -ErrorAction SilentlyContinue
  $secret.Dispose()
}
