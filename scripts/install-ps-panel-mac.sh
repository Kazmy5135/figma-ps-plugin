#!/bin/sh
# macOS 安装 PS 面板：开启 CEP 调试模式 + 链接到用户扩展目录。卸载：加参数 --uninstall
set -e
SRC="$(cd "$(dirname "$0")/../ps-plugin" && pwd)"
EXT="$HOME/Library/Application Support/Adobe/CEP/extensions"
TARGET="$EXT/com.ps2figma.panel"
if [ "$1" = "--uninstall" ]; then
  [ -L "$TARGET" ] && rm "$TARGET"
  echo "已卸载：$TARGET"; exit 0
fi
for v in 9 10 11 12; do defaults write com.adobe.CSXS.$v PlayerDebugMode 1; done
mkdir -p "$EXT"
[ -L "$TARGET" ] && rm "$TARGET"
ln -s "$SRC" "$TARGET"
echo "已链接：$TARGET -> $SRC；请重启 Photoshop"
