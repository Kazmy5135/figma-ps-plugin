# 安装 / 卸载 Photoshop 面板（CEP，未签名开发模式）
#   安装：powershell -ExecutionPolicy Bypass -File scripts\install-ps-panel.ps1
#   卸载：powershell -ExecutionPolicy Bypass -File scripts\install-ps-panel.ps1 -Uninstall
# 做两件事：
#   1. HKCU\Software\Adobe\CSXS.9~12 写 PlayerDebugMode=1（允许加载未签名面板，只影响当前用户）
#   2. 在 %APPDATA%\Adobe\CEP\extensions\com.ps2figma.panel 建一个指向仓库 ps-plugin 的目录链接
# 装完重启 Photoshop，菜单：窗口 → 扩展（旧版）→ PS → Figma 同步
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'

$src = (Resolve-Path (Join-Path $PSScriptRoot '..\ps-plugin')).Path
$extDir = Join-Path $env:APPDATA 'Adobe\CEP\extensions'
$target = Join-Path $extDir 'com.ps2figma.panel'

function Remove-Link($path) {
  if (-not (Test-Path $path)) { return }
  $item = Get-Item $path -Force
  if ($item.LinkType) {
    $item.Delete()   # 只删链接，不动仓库里的文件
  } else {
    throw "$path 是一个普通文件夹（不是本脚本建的链接），请手动确认后删除"
  }
}

if ($Uninstall) {
  Remove-Link $target
  Write-Host "已卸载面板链接：$target"
  Write-Host "（PlayerDebugMode 注册表项保留，别的未签名面板可能也要用；要还原可手动删掉）"
  return
}

if (-not (Test-Path (Join-Path $src 'node_modules\ws'))) {
  throw "缺少 ps-plugin\node_modules\ws，请先在 ps-plugin 目录运行 npm install"
}

foreach ($v in 9, 10, 11, 12) {
  $key = "HKCU:\Software\Adobe\CSXS.$v"
  if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }
  Set-ItemProperty -Path $key -Name 'PlayerDebugMode' -Value '1' -Type String
}
Write-Host '已开启 CEP 调试模式（PlayerDebugMode=1）'

New-Item -ItemType Directory -Force $extDir | Out-Null
Remove-Link $target
New-Item -ItemType Junction -Path $target -Target $src | Out-Null
Write-Host "已链接：$target -> $src"
Write-Host '请重启 Photoshop，然后在 窗口 → 扩展（旧版）→ PS → Figma 同步 打开面板。'
