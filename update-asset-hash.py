# -*- coding: utf-8 -*-
"""
更新 index.html 里所有 JS/CSS 的内容哈希（?v=hXXXXXXXX）。
用法：改完任何 JS/CSS 后运行  python update-asset-hash.py
作用：文件名带内容哈希 → SW 走 cacheFirst → 平时打开秒开、不每次重下；
      只有内容真变的文件才重新下载，其余命中缓存。
"""
import re, hashlib, os

ROOT = os.path.dirname(os.path.abspath(__file__))
HTML = os.path.join(ROOT, 'index.html')


def content_hash(path):
    with open(path, 'rb') as f:
        return 'h' + hashlib.md5(f.read()).hexdigest()[:8]


def main():
    s = open(HTML, encoding='utf-8').read()
    changed = []

    def repl(m):
        kind, fn = m.group(1), m.group(2)
        p = os.path.join(ROOT, fn)
        if not os.path.exists(p):
            return m.group(0)
        h = content_hash(p)
        old_match = re.search(r'\?v=([^"&]+)', m.group(0))
        old = old_match.group(1) if old_match else ''
        if old != h:
            changed.append(fn)
        return '%s="%s?v=%s"' % (kind, fn, h)

    # 匹配 src="/href=" 的 js/css，?v= 可以是任意旧值或没有
    new = re.sub(
        r'(src|href)="([^"?]+\.(?:js|css))(?:\?v=[^"]*)?"',
        repl, s
    )
    open(HTML, 'w', encoding='utf-8').write(new)
    print('已更新 index.html 内容哈希。变化的文件（%d 个）:' % len(changed))
    for f in changed:
        print('  ', f)
    if not changed:
        print('   （无变化，缓存不会失效）')
    print('\n记得：改了 JS/CSS 后要手动升 sw.js 的 CACHE_VERSION + DEPLOY_TAG，然后一起推送。')


if __name__ == '__main__':
    main()
