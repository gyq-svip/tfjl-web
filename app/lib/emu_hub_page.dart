import 'package:flutter/material.dart';
import 'arcade_game/arcade_game_page.dart';
import 'gba_game/gba_game_page.dart';
import 'nes_game/nes_game_page.dart';
import 'telemetry.dart';

/// 模拟器统一入口：一个选项面板选择 NES / GBA / 街机
/// 选中后先关闭面板，再以 opaque:false 打开对应模拟器页，保证透明动画背景干净、不与工具页文字叠加。
Future<void> showEmuHubSheet(BuildContext context) async {
  Telemetry.I.enterPage('emu_hub');
  void open(Widget page) {
    Navigator.push(context, PageRouteBuilder(
      opaque: false,
      pageBuilder: (_, __, ___) => page,
      transitionsBuilder: (_, a, __, child) =>
          FadeTransition(opacity: a, child: child),
    ));
  }

  Widget card({
    required String emoji,
    required String title,
    required String desc,
    required List<String> tags,
    required Color accent,
    required Widget page,
    required BuildContext sheetCtx,
  }) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 6, 14, 6),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: () {
            Navigator.pop(sheetCtx);
            Future.microtask(() {
              if (context.mounted) open(page);
            });
          },
          child: Container(
            padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
            decoration: BoxDecoration(
              color: const Color(0xFF20203C),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: accent.withOpacity(0.6), width: 1.2),
            ),
            child: Row(children: [
              Container(
                width: 50, height: 50,
                decoration: BoxDecoration(
                  color: accent.withOpacity(0.16),
                  borderRadius: BorderRadius.circular(12),
                ),
                alignment: Alignment.center,
                child: Text(emoji, style: const TextStyle(fontSize: 26)),
              ),
              const SizedBox(width: 12),
              Expanded(child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: TextStyle(
                    fontSize: 15.5, fontWeight: FontWeight.bold, color: accent)),
                  const SizedBox(height: 3),
                  Text(desc, style: const TextStyle(
                    fontSize: 11, color: Color(0xFFD5DAEA), height: 1.3)),
                  const SizedBox(height: 6),
                  Wrap(spacing: 5, runSpacing: 4, children: [
                    for (final t in tags)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                          color: accent.withOpacity(0.12),
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Text(t, style: TextStyle(
                          fontSize: 9.5, color: accent.withOpacity(0.95))),
                      ),
                  ]),
                ],
              )),
              const Icon(Icons.chevron_right, color: Color(0xFF9AA4B8), size: 22),
            ]),
          ),
        ),
      ),
    );
  }

  await showModalBottomSheet<void>(
    context: context,
    backgroundColor: const Color(0xFF141428),
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
    ),
    builder: (ctx) => SafeArea(child: SingleChildScrollView(child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
          child: Row(children: [
            const Text('🎮 选择模拟器', style: TextStyle(
              fontSize: 16, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B))),
            const Spacer(),
            IconButton(
              icon: const Icon(Icons.close, size: 18, color: Color(0xFF9AA4B8)),
              onPressed: () => Navigator.pop(ctx),
            ),
          ]),
        ),
        const Padding(
          padding: EdgeInsets.fromLTRB(18, 0, 18, 6),
          child: Text('按键布局 / 一键连招宏 / 3 存档卡槽通用',
            style: TextStyle(fontSize: 10.5, color: Color(0xFF9AA4B8))),
        ),
        card(
          emoji: '🕹',
          title: 'NES 模拟器',
          desc: '内置经典游戏 + 云端游戏库 + 本地 ROM',
          tags: const ['内置保底', '云端游戏库', '本地导入'],
          accent: const Color(0xFF7CFC9B),
          page: const NesGamePage(),
          sheetCtx: ctx,
        ),
        card(
          emoji: '🎮',
          title: 'GBA 模拟器',
          desc: '云端 GBA 游戏库 + 本地 ROM，默认竖屏透明背景',
          tags: const ['云端游戏库', '本地导入', '屏幕缩放'],
          accent: const Color(0xFF64B5F6),
          page: const GbaGamePage(),
          sheetCtx: ctx,
        ),
        card(
          emoji: '👾',
          title: '街机模拟器',
          desc: '内置 4 款原创益智街机（打砖块 / 俄罗斯方块 / 贪吃蛇 / 2048），另支持 PGM 核心 + 游戏 zip 本地导入',
          tags: const ['内置原创街机', 'PGM 本地导入', '一键连招宏'],
          accent: const Color(0xFFFFB74D),
          page: const ArcadeGamePage(),
          sheetCtx: ctx,
        ),
        const SizedBox(height: 10),
      ],
    ))),
  );
}
