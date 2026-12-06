"""Render BreakMyDay's four-ray, fractured sunrise plugin icon."""

from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "plugin/assets/brand/breakmyday-icon.png"
SCALE = 32
SIZE = 128 * SCALE
WHITE = (255, 255, 255, 255)


def box(*values: float) -> tuple[int, ...]:
    return tuple(round(value * SCALE) for value in values)


def pill(draw: ImageDraw.ImageDraw, start: tuple[float, float],
         end: tuple[float, float], width: float) -> None:
    radius = width / 2
    draw.line((*box(*start), *box(*end)), fill=WHITE, width=round(width * SCALE))
    for x, y in (start, end):
        draw.ellipse(box(x - radius, y - radius, x + radius, y + radius), fill=WHITE)


image = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(image)
draw.rounded_rectangle(box(2, 2, 126, 126), radius=round(25 * SCALE),
                       fill=(17, 19, 24, 255), outline=(47, 52, 60, 255),
                       width=round(1.5 * SCALE))

# Exactly four rays, set around the half-sun like the Daybreak mark.
for start, end in (
    ((31, 51), (38, 56)),
    ((50, 38), (53, 47)),
    ((78, 38), (75, 47)),
    ((97, 51), (90, 56)),
):
    pill(draw, start, end, 4.8)

sun_mask = Image.new("L", (SIZE, SIZE), 0)
sun = ImageDraw.Draw(sun_mask)
sun.pieslice(box(38, 56, 90, 108), 180, 360, fill=255)
sun.polygon([box(*point) for point in (
    (67, 55), (74, 59), (65, 69), (72, 75),
    (64, 83), (57, 83), (65, 73), (59, 68),
)], fill=0)
image.paste(WHITE, (0, 0, SIZE, SIZE), sun_mask)

pill(draw, (29, 91), (99, 91), 6)
OUTPUT.parent.mkdir(parents=True, exist_ok=True)
image.resize((1024, 1024), Image.Resampling.LANCZOS).save(OUTPUT, optimize=True)
print(OUTPUT)
