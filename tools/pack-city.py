# Turns the raw files from bake-city.js into the images the game loads:
#   python3 tools/pack-city.py <out dir of bake-city.js> <city folder in the repo>
# Both are lossless; every byte is data, so nothing may recompress them lossily.
# The bake's rows run from the south; the game's z runs south, so the images are stored north edge first.
import json, os, sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
meta = json.load(open(os.path.join(src, 'city.json')))
w, h = meta['width'], meta['height']
os.makedirs(dst, exist_ok=True)
Image.frombytes('RGB', (w, h), open(os.path.join(src, 'city.rgb'), 'rb').read()).transpose(Image.FLIP_TOP_BOTTOM).save(os.path.join(dst, meta['map']), lossless=True, quality=100, method=6)
Image.frombytes('RGB', (w // 4, h // 4), open(os.path.join(src, 'top.rgb'), 'rb').read()).transpose(Image.FLIP_TOP_BOTTOM).save(os.path.join(dst, meta['top']), optimize=True)
if 'land' in meta:
    Image.frombytes('RGB', (w // 2, h // 2), open(os.path.join(src, 'land.rgb'), 'rb').read()).transpose(Image.FLIP_TOP_BOTTOM).save(os.path.join(dst, meta['land']), optimize=True)
json.dump(meta, open(os.path.join(dst, 'city.json'), 'w'))
