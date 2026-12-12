# Makes the app icons in public/ from design/logo.png (the logo on a transparent background).
# Run from the repo root after changing the logo:  python3 tools/make-icons.py   (needs Pillow)
from PIL import Image

BG = (28, 22, 17, 255)  # matches the manifest's background_color, #1c1611
src = Image.open('design/logo.png').convert('RGBA')
obj = src.crop(src.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox())


def place(size, height_frac, bg):
    canvas = Image.new('RGBA', (size, size), bg or (0, 0, 0, 0))
    h = round(size * height_frac)
    w = round(obj.width * h / obj.height)
    canvas.alpha_composite(obj.resize((w, h), Image.LANCZOS), ((size - w) // 2, (size - h) // 2))
    return canvas.convert('RGB') if bg else canvas


ICONS = {
    'icon-512.png': (512, 0.82, BG),
    'icon-192.png': (192, 0.82, BG),
    'icon-120.png': (120, 0.82, BG),
    'apple-touch-icon.png': (180, 0.80, BG),
    'icon-maskable-512.png': (512, 0.66, BG),  # stays inside the 80% circle Android may crop to
    'favicon.png': (64, 0.98, None),  # transparent, for browser tabs
}
for name, (size, frac, bg) in ICONS.items():
    place(size, frac, bg).save('public/' + name, optimize=True)
    print('wrote public/' + name)
