"""產生 PWA 圖示：深石板藍底 + 白色上升折線與箭頭（無文字）。"""
from PIL import Image, ImageDraw

BG = (0x2e, 0x6f, 0x8e)

def draw(size):
    S = size * 4  # 超取樣以平滑邊緣
    im = Image.new("RGB", (S, S), BG)
    d = ImageDraw.Draw(im)
    # 全幅背景（maskable 安全區：內容集中在中央 70%）
    pts = [(.24, .66), (.40, .52), (.52, .60), (.74, .34)]
    pts = [(x * S, y * S) for x, y in pts]
    w = int(S * .06)
    d.line(pts, fill="white", width=w, joint="curve")
    for x, y in pts:
        d.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill="white")
    # 箭頭
    tx, ty = pts[-1]
    a = S * .13
    d.polygon([(tx + a * .55, ty - a * .55), (tx - a * .75, ty - a * .35), (tx + a * .35, ty + a * .75)], fill="white")
    return im.resize((size, size), Image.LANCZOS)

for s in (180, 192, 512):
    draw(s).save(f"icon-{s}.png")
print("ok")
