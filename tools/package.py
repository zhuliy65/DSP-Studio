#!/usr/bin/env python3
"""
DSP Studio · 生成离线发布压缩包（只用 Python 标准库）

用法（在 DSP-Studio 目录下，先运行 node tools/build.js）：
    python3 tools/package.py

把 release/DSP-Studio/ 整个文件夹打成 release/DSP-Studio-v<版本>-离线版.zip，
压缩包内顶层是 DSP-Studio/ 文件夹；中文文件名按 UTF-8 写入（zipfile 自动设置 UTF-8 标志位，
Windows 10/11 资源管理器可正确显示）。最后打印压缩包的大小与 SHA-256，并核对包内文件与 manifest.json 一致。
"""
import hashlib
import json
import pathlib
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'release' / 'DSP-Studio'


def main() -> int:
    man_path = SRC / 'manifest.json'
    if not man_path.exists():
        print('找不到 release/DSP-Studio/manifest.json：请先运行 node tools/build.js', file=sys.stderr)
        return 1
    manifest = json.loads(man_path.read_text(encoding='utf-8'))
    version = manifest['version']
    out = ROOT / 'release' / f'DSP-Studio-v{version}-离线版.zip'
    files = sorted(p for p in SRC.iterdir() if p.is_file())
    with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for p in files:
            z.write(p, f'DSP-Studio/{p.name}')
    # 核对：包内每个文件的 SHA-256 与 manifest 一致
    expect = {f['file']: f['sha256'] for f in manifest['files']}
    with zipfile.ZipFile(out) as z:
        names = z.namelist()
        for name in names:
            short = name.split('/', 1)[1]
            if short == 'manifest.json':
                continue
            got = hashlib.sha256(z.read(name)).hexdigest()
            if expect.get(short) != got:
                print(f'校验失败：{name}', file=sys.stderr)
                return 1
    digest = hashlib.sha256(out.read_bytes()).hexdigest()
    print(f'已生成 {out.relative_to(ROOT)}（{out.stat().st_size} 字节，{len(names)} 个文件）')
    print(f'SHA-256 {digest}')
    # SHA256SUMS.txt 列出 release/ 下所有版本的离线包（v1.0.1 起保留历史版本，例如 v1.0.0 独立验收时的原包）
    lines = []
    for z in sorted((ROOT / 'release').glob('DSP-Studio-v*-离线版.zip')):
        lines.append(f'{hashlib.sha256(z.read_bytes()).hexdigest()}  {z.name}')
    (ROOT / 'release' / 'SHA256SUMS.txt').write_text('\n'.join(lines) + '\n', encoding='utf-8')
    return 0


if __name__ == '__main__':
    sys.exit(main())
