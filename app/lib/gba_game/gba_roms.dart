/// 🎮 GBA 内置游戏清单（刻意留空，避免 APK 体积膨胀）
/// GBA 单款通常 4~16MB，全部走云端 games/gba/ 下发 + 手机自动缓存：
/// 已预置「快打旋风 ON换人版」在 games/gba/final_fight_on_swap.gba，
/// 待 GBA 内核接入后，GameRomCloud 用 platform='gba' 即可直接拉取缓存。
/// 若以后确实要内置 1 款保底 GBA，在此添加 BuiltinRom 并把文件放进 assets/games/gba/。
const List<String> kBuiltinGbaRoms = [];
