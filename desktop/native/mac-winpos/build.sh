#!/bin/zsh
# 编"量窗口"小工具：一份同时能在 M 系列和英特尔 Mac 上跑。只用系统自带的编译器，不联网。
set -e
cd "${0:A:h}"
clang -O2 -Wall -Wextra -arch arm64 -arch x86_64 -mmacosx-version-min=13.0 -framework ApplicationServices mac-winpos.c -o mac-winpos
strip -x mac-winpos
codesign -f -s - --identifier local.typingcat.winpos mac-winpos   # 临时签名；正式打包时跟着整个程序重签
lipo -archs mac-winpos; ls -l mac-winpos
