"""글꼴·아이콘을 쓰는 글자만 뽑아 src/assets에 둔다. 아이콘을 추가할 때만 다시 돌린다.
사용: python tools/make-fonts.py <글꼴이 든 폴더>   (fonttools, brotli 필요)
Pretendard: SIL OFL 1.1 / Material Symbols: Apache 2.0
"""
import json, os, sys
from fontTools.ttLib import TTFont
from fontTools.subset import Subsetter, Options
from fontTools.varLib.instancer import instantiateVariableFont

ICONS = """groups list_alt rule view_module folder_open save download delete edit add close undo push_pin lock_open upload arrow_back circle badge splitscreen trending_up trending_down
autorenew swap_horiz arrow_forward play_arrow tune person_search error check_circle bar_chart lock""".split()
src, out = sys.argv[1], os.path.join(os.path.dirname(__file__), '..', 'src', 'assets')

def write(font, chars, name):
    o = Options(); o.flavor = 'woff2'; o.layout_features = ['kern', 'tnum']; o.name_IDs = [0, 1, 2, 13, 14]
    s = Subsetter(o); s.populate(unicodes=chars); s.subset(font)
    font.flavor = 'woff2'; font.save(os.path.join(out, name))
    print(name, os.path.getsize(os.path.join(out, name)) // 1024, 'KB')

# 한글은 KS X 1001의 2,350자. 빠진 글자는 맑은 고딕으로 보인다
hangul = [ord(bytes([a, b]).decode('euc-kr')) for a in range(0xB0, 0xC9) for b in range(0xA1, 0xFF)]
extra = [ord(c) for c in '·×→↔—–…‘’“”~○']
text = TTFont(os.path.join(src, 'public/lib/pretendard-variable.woff2'))
write(instantiateVariableFont(text, {'wght': (400, 800)}), hangul + extra + list(range(0x20, 0x7F)) + list(range(0x3131, 0x3164)), 'pretendard.woff2')

icon = TTFont(os.path.join(src, 'node_modules/material-symbols/material-symbols-outlined.woff2'))
by_glyph = {g: c for c, g in icon.getBestCmap().items() if c >= 0xE000}
codes = {n: by_glyph[n] for n in ICONS}
axes = {a.axisTag: {'FILL': 0, 'wght': 400, 'GRAD': 0, 'opsz': 24}[a.axisTag] for a in icon['fvar'].axes}
write(instantiateVariableFont(icon, axes), list(codes.values()), 'icons.woff2')
json.dump({n: chr(c) for n, c in codes.items()}, open(os.path.join(out, 'icons.json'), 'w'), indent=1)
