#!/bin/zsh
# 编听键盘小程序：一份同时能在 M 系列和英特尔 Mac 上跑的 mac-keytap。只用系统自带的编译器，不联网。
#   build.sh            编正式的，放在本文件夹
#   build.sh test 路径  编测试用的（权限是假的、键是喂的），产品不带
set -e
cd "${0:A:h}"
F=(-O2 -Wall -Wextra -fblocks -arch arm64 -arch x86_64 -mmacosx-version-min=13.0 -framework ApplicationServices mac-keytap.c)
if [ "$1" = test ]; then clang -DKEYTAP_TEST $F -o "$2"; codesign -f -s - "$2"; exit; fi
clang $F -o mac-keytap
strip -x mac-keytap
codesign -f -s - --identifier local.typingcat.keytap mac-keytap   # 临时签名，没有开发者身份；正式打包时跟着整个程序重签
lipo -archs mac-keytap; ls -l mac-keytap
