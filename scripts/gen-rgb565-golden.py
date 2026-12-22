"""Regenerate src/shared/display/fixtures/rgb565-golden.json from the Python reference.

The fixture holds RGBA input pixels and the bytes that `image_to_RGB565(image, "little")` of
turing-smart-screen-python produces for them. `src/shared/display/rgb565.golden.test.ts` compares the
TypeScript converter against it, so CI needs neither Python nor the reference repository.

Only run this when the reference changed or a case is added. It needs numpy and Pillow and a
checkout of https://github.com/mathoudebine/turing-smart-screen-python:

    python scripts/gen-rgb565-golden.py <path to the turing-smart-screen-python checkout>
"""

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "src" / "shared" / "display" / "fixtures" / "rgb565-golden.json"
if len(sys.argv) != 2:
    sys.exit("Usage: python scripts/gen-rgb565-golden.py <path to the turing-smart-screen-python checkout>")
reference = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(reference))
from library.lcd.serialize import image_to_RGB565  # noqa: E402


def case(name: str, why: str, width: int, height: int, rgba: np.ndarray) -> dict:
    """Run the reference on one RGBA image and record input and output."""
    assert rgba.shape == (height, width, 4) and rgba.dtype == np.uint8
    image = Image.fromarray(rgba)
    expected = image_to_RGB565(image, "little")
    assert len(expected) == width * height * 2
    return {
        "name": name,
        "why": why,
        "width": width,
        "height": height,
        "rgba": rgba.tobytes().hex(),
        "rgb565le": expected.hex(),
    }


ramp = np.arange(256, dtype=np.uint8)
zero = np.zeros(256, dtype=np.uint8)
opaque = np.full(256, 255, dtype=np.uint8)
ramps = np.stack(
    [
        np.stack([ramp, zero, zero, opaque], axis=-1),
        np.stack([zero, ramp, zero, opaque], axis=-1),
        np.stack([zero, zero, ramp, opaque], axis=-1),
        np.stack([ramp, ramp, ramp, opaque], axis=-1),
    ]
)

corners = np.array(
    [
        [0, 0, 0], [255, 0, 0], [0, 255, 0], [0, 0, 255],
        [255, 255, 255], [128, 128, 128], [1, 2, 3], [254, 253, 252],
        [63, 127, 191], [31, 31, 31], [224, 224, 224], [17, 34, 51],
    ],
    dtype=np.uint8,
).reshape(3, 4, 3)
corners = np.concatenate([corners, np.full((3, 4, 1), 255, dtype=np.uint8)], axis=-1)

# Seeded, so the file stays the same when regenerated; the alpha channel is random on purpose
# (both converters must ignore it).
rng = np.random.RandomState(565)
noise = rng.randint(0, 256, size=(24, 32, 4)).astype(np.uint8)

cases = [
    case("channel-ramps", "every value 0..255 of R, G, B and grey on its own row", 256, 4, ramps),
    case("edge-colours", "black, primaries, white, grey and values next to a quantisation step", 4, 3, corners),
    case("noise-with-alpha", "seeded random pixels with random alpha (alpha must be ignored)", 32, 24, noise),
]
OUT.write_text(json.dumps({"cases": cases}, indent=2) + "\n", encoding="utf-8")
print(f"wrote {OUT} ({len(cases)} cases)")
