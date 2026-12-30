#!/usr/bin/env node
// 同步 main -> pages（GitHub Pages 部署源 = pages 分支，2026-12-30 立）
// 用法：node scripts/sync_pages.js
// 只做同步，不改文件、不打包、不发布 exe。
const { execFileSync } = require('child_process');

const env = Object.assign({}, process.env);
['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'].forEach(k => delete env[k]);

function git(args) {
    return execFileSync('git', ['-c', 'http.version=HTTP/1.1'].concat(args), {
        encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe']
    }).trim();
}
function gitOk(args) {
    try { git(args); return true; } catch (e) { return false; }
}

try {
    git(['fetch', 'origin', 'main', 'pages']);
    const mainSha = git(['rev-parse', 'origin/main']);
    const pagesSha = git(['rev-parse', 'origin/pages']);

    if (mainSha === pagesSha) {
        console.log('ALREADY_SYNCED ' + mainSha.slice(0, 8) + ' — pages 已是最新，无需同步');
        process.exit(0);
    }
    // 安全校验：pages 不能有 main 缺少的提交，避免覆盖掉别的机器推到 pages 的内容
    if (!gitOk(['merge-base', '--is-ancestor', 'origin/pages', 'origin/main'])) {
        console.error('ABORT: origin/pages 有 origin/main 不包含的提交，请先人工核对差异：');
        console.error('  git log --oneline origin/main..origin/pages');
        console.error('  git diff --stat origin/main origin/pages');
        process.exit(1);
    }
    // 本地若落后于 origin/main，先提示（不强制改工作区）
    const head = git(['rev-parse', 'HEAD']);
    if (head !== mainSha) {
        console.log('NOTE: 当前 HEAD ' + head.slice(0, 8) + ' 与 origin/main ' + mainSha.slice(0, 8) + ' 不同，同步仍以 origin/main 为准');
    }
    git(['push', '--force-with-lease=pages:' + pagesSha, 'origin', 'main:pages']);
    console.log('SYNCED pages: ' + pagesSha.slice(0, 8) + ' -> ' + mainSha.slice(0, 8));
    console.log('下一步：等 Pages 构建约 40 秒，然后直连验收版本号：');
    console.log("  curl --noproxy '*' https://gyq-svip.github.io/tfjl-web/sw.js | grep CACHE_VERSION");
} catch (e) {
    console.error('SYNC_FAILED:', (e.stderr || e.message || String(e)).trim().slice(0, 800));
    process.exit(1);
}
