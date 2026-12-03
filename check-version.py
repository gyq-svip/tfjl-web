#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""发版前核对所有版本号一致，防止只改 pubspec/线上清单却漏了 app 内置版本号
    （2026-12-03 踩坑：内置 appVersion 停在 1.9.0 → app 一直提示升级到 1.9.1，无限循环）。

用法: python D:/tfjl-web/check-version.py
退出码: 0=全部一致, 1=有不一致
"""
import re, json, sys, os

ROOT = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(ROOT, 'app')

def read(p):
    with open(p, encoding='utf-8') as f:
        return f.read()

def pubspec_ver(p):
    m = re.search(r'^version:\s*(\d+\.\d+\.\d+)', read(p), re.M)
    return m.group(1) if m else None

def dart_ver(p):
    m = re.search(r"appVersion\s*=\s*'(\d+\.\d+\.\d+)'", read(p))
    return m.group(1) if m else None

versions = {
    'pubspec (源码)': pubspec_ver(os.path.join(os.path.dirname(ROOT), 'tfjl_app', 'pubspec.yaml')),
    'pubspec (CI副本)': pubspec_ver(os.path.join(APP, 'pubspec.yaml')),
    'models.dart appVersion': dart_ver(os.path.join(APP, 'lib', 'models.dart')),
    'mobile_heartbeat.dart appVersion': dart_ver(os.path.join(APP, 'lib', 'mobile_heartbeat.dart')),
    'app-version.json': json.loads(read(os.path.join(ROOT, 'app-version.json'))).get('version'),
}

for k, v in versions.items():
    print(f'  {k:38s} {v}')

uniq = set(v for v in versions.values() if v)
ok = len(uniq) == 1 and None not in versions.values()
if ok:
    print(f'✅ 全部一致: v{uniq.pop()}')
    sys.exit(0)
else:
    print('❌ 版本号不一致！发版前必须全部统一。')
    sys.exit(1)
