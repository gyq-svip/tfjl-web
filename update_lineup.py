#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
一键更新活动阵容（天下会 / MachinariumCardTableData）
用法：双击 update_lineup.bat 或 python update_lineup.py

流程：
  1. 从本机微信小游戏缓存 cacheList.json 找到【最新】staticTableData import 包 URL
  2. 从官方 CDN 拉该表包
  3. 解析 MachinariumCardTableData（14套 = 7天×A/B），英雄 id -> 中文名 -> 老马短名
  4. 写入索引 Gist 的 activity_lineup_fetched.json（管理员「一键提取」按钮读取它填入编辑框）

不通：不自动下发全站，管理员核对后再点「保存并下发」。
"""
import os
import sys
import json
import csv
import io
import base64
import urllib.request
import urllib.error
from pathlib import Path

BASE = Path(__file__).resolve().parent
CACHE_ROOT = Path(os.environ.get('APPDATA', '')) / 'Tencent' / 'xwechat' / 'radium' / 'users'
APPID = 'wxa46b2910643e4c31'
CDN_BASE = 'https://tfjlwecdn.gameserver.iplay11g.com/res/remote/'

# token 解密（与 app-core.js _decTok 一致）
ENC_TOKEN = (BASE / 'gist-enc.txt').read_text(encoding='utf-8').strip()
KEY = 'TFJL-2026-GIST'
INDEX_GIST_ID = 'a32a0628bd9275f3a4922cd12cf298c9'
FETCHED_FILE = 'activity_lineup_fetched.json'

# 老马脚本短名转换（与 lineup-library.js LAOMA 一致）
SHORT = {'邪能火炮': '火炮', '地精宝库': '宝库', '侏儒射线': '射线'}


def dec_token():
    raw = base64.b64decode(ENC_TOKEN)
    return ''.join(chr(b ^ ord(KEY[i % len(KEY)])) for i, b in enumerate(raw))


def http_get(url, timeout=120):
    req = urllib.request.Request(url, headers={'User-Agent': 'tfjl-lineup-updater/1.0'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode('utf-8', errors='replace')


def http_patch(url, body, token):
    data = json.dumps(body).encode('utf-8')
    req = urllib.request.Request(url, data=data, method='PATCH', headers={
        'Authorization': 'token ' + token,
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
        'User-Agent': 'tfjl-lineup-updater/1.0',
    })
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.status, r.read().decode('utf-8', errors='replace')


def find_latest_package():
    """从本机微信缓存找出【最后更新】的 staticTableData import 包 URL。
    返回 (url, lastTime)。找不到返回 (None, 0)。"""
    best_url, best_t = None, 0
    if not CACHE_ROOT.exists():
        return None, 0
    for user_dir in CACHE_ROOT.iterdir():
        cache = user_dir / 'applet' / 'local' / APPID / 'usr' / 'gamecaches' / 'cacheList.json'
        if not cache.exists():
            continue
        try:
            d = json.loads(cache.read_text(encoding='utf-8'))
        except Exception:
            continue
        for url, meta in (d.get('files') or {}).items():
            if '/staticTableData/import/' not in url:
                continue
            t = meta.get('lastTime', 0)
            if isinstance(t, str):
                try:
                    t = int(t)
                except Exception:
                    t = 0
            if t > best_t:
                best_t, best_url = t, url
    return best_url, best_t


def load_id2name():
    heroes = json.loads((BASE / 'data' / 'heroes.json').read_text(encoding='utf-8'))
    m = {}
    for h in heroes:
        for k in ('id', 'heroId', 'itemId'):
            if h.get(k):
                m[str(h[k])] = h.get('name')
    return m


def parse_lineup(pkg_text, id2name):
    """解析表包，返回 [{day, A:[10], B:[10]}, ...]"""
    d = json.loads(pkg_text)
    card_csv = None
    for item in d[5]:
        try:
            inner = item[0][0]
            if isinstance(inner, list) and len(inner) >= 3 and inner[1] == 'MachinariumCardTableData':
                card_csv = inner[2]
                break
        except Exception:
            pass
    if not card_csv:
        raise RuntimeError('表包里没有 MachinariumCardTableData')

    groups = {}
    rows = list(csv.reader(io.StringIO(card_csv)))
    for r in rows[3:]:
        if not r or not r[0].strip().isdigit():
            continue
        ids = [x.strip() for x in str(r[1]).replace('\n', ',').split(',') if x.strip().isdigit()]
        names = [SHORT.get(id2name.get(i, i), id2name.get(i, i)) for i in ids]
        groups[int(r[0])] = names

    # 轮转表：第N天 = 卡组 2N-1 / 2N，8天循环
    result = []
    for day in range(1, 8):
        k = (day - 1) % 7 + 1
        a = groups.get(2 * k - 1, [])
        b = groups.get(2 * k, [])
        if len(a) != 10 or len(b) != 10:
            raise RuntimeError('第%d天卡组不完整 A=%d B=%d' % (day, len(a), len(b)))
        result.append({'day': day, 'A': a, 'B': b})
    return result


def main():
    print('=' * 56)
    print(' 活动阵容一键更新（天下会 / MachinariumCardTableData）')
    print('=' * 56)

    url, ts = find_latest_package()
    if not url:
        print('❌ 没在本机微信缓存找到 staticTableData 表包。')
        print('   请先在微信里打开一次塔防精灵小游戏，让它下载最新配置表，再运行本脚本。')
        sys.exit(1)
    print('找到最新表包:', url.split('/res/remote/')[-1])
    if ts:
        import datetime
        print('缓存时间:', datetime.datetime.fromtimestamp(ts / 1000).strftime('%Y-%m-%d %H:%M:%S'))

    print('正在从官方 CDN 拉表包（约 16MB）...')
    try:
        full_url = url if url.startswith('http') else CDN_BASE + url.split('/res/remote/')[-1]
        pkg = http_get(full_url)
    except Exception as e:
        print('❌ 拉表包失败:', e)
        sys.exit(1)
    print('  拉到 %.1f MB' % (len(pkg.encode('utf-8')) / 1024 / 1024))

    id2name = load_id2name()
    try:
        lineup = parse_lineup(pkg, id2name)
    except Exception as e:
        print('❌ 解析失败:', e)
        sys.exit(1)

    print('✅ 解析出 7 天阵容:')
    for row in lineup:
        print('  第%d天 A: %s' % (row['day'], ','.join(row['A'])))
        print('  第%d天 B: %s' % (row['day'], ','.join(row['B'])))

    payload = {
        'title': '天下会（自动提取）',
        'list': lineup,
        'source': url.split('/res/remote/')[-1],
        'ts': int(__import__('time').time() * 1000),
    }

    token = dec_token()
    api = 'https://api.github.com/gists/' + INDEX_GIST_ID
    print('正在写入云端 Gist (%s)...' % FETCHED_FILE)
    try:
        status, resp = http_patch(api, {'files': {FETCHED_FILE: {'content': json.dumps(payload, ensure_ascii=False, indent=2)}}}, token)
        if status == 200:
            print('✅ 写入成功！现在去管理员「活动阵容维护」点「一键提取」即可填入。')
        else:
            j = json.loads(resp)
            print('❌ 写入失败 HTTP %d: %s' % (status, j.get('message', resp[:200])))
            if 'rate limit' in str(j.get('message', '')).lower():
                print('   （GitHub API 限流，稍后再试即可）')
            sys.exit(1)
    except Exception as e:
        print('❌ 写入异常:', e)
        sys.exit(1)


if __name__ == '__main__':
    main()
