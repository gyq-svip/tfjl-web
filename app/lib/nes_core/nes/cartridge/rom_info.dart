/// 精简版 ROM 元信息（原 NESd RomInfo 去掉 riverpod/json 依赖）
class RomInfo {
  const RomInfo({required this.name, required this.path, required this.hash, this.slot});
  final String name;
  final String path;
  final String hash;
  final int? slot;
}
