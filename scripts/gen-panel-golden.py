"""Regenerate src/shared/display/fixtures/panel-golden.json from the Python reference.

The fixture holds what the serial drivers of turing-smart-screen-python write for a list of calls, recorded with a fake
serial port. `src/shared/display/drivers/drivers.golden.test.ts` makes the same calls on the TypeScript drivers and compares
the bytes, so CI needs neither Python nor the reference repository. Long transfers are kept as a hash.

Only run this when the reference changed or a case is added. It needs numpy, Pillow and pyserial and a checkout of
https://github.com/mathoudebine/turing-smart-screen-python:

    python scripts/gen-panel-golden.py <path to the turing-smart-screen-python checkout>
"""

import hashlib
import importlib
import json
import sys
import time
from pathlib import Path

import numpy as np
import serial
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "src" / "shared" / "display" / "fixtures" / "panel-golden.json"
if len(sys.argv) != 2:
    sys.exit("Usage: python scripts/gen-panel-golden.py <path to the turing-smart-screen-python checkout>")
sys.path.insert(0, str(Path(sys.argv[1]).resolve()))
time.sleep = lambda _seconds: None

# Keep transfers up to this length as hex, longer ones as a hash.
HEX_LIMIT = 700


class FakeSerial:
    """Records every write and hands out one prepared answer."""

    def __init__(self, answer: bytes):
        self.answer = answer
        self.written = bytearray()

    def write(self, data: bytes) -> None:
        self.written += data

    def read(self, _size: int) -> bytes:
        return self.answer

    def readall(self) -> bytes:
        return b""

    def flush(self) -> None:
        pass

    def reset_input_buffer(self) -> None:
        pass

    def close(self) -> None:
        pass

    def take(self) -> dict:
        data = bytes(self.written)
        self.written.clear()
        if len(data) <= HEX_LIMIT:
            return {"bytes": len(data), "hex": data.hex()}
        return {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def picture(x: int, y: int, width: int, height: int) -> Image.Image:
    """The part of the test picture at (x, y); the same formula is in the test."""
    ys, xs = np.mgrid[y : y + height, x : x + width]
    rgb = np.stack([xs * 7 + ys, xs + ys * 5, xs * 3 + ys * 11], axis=-1).astype(np.uint8)
    return Image.fromarray(rgb)


# name, module, class, constructor size, the answer to the first question of the driver
PANELS = [
    ("revA", "lcd_comm_rev_a", "LcdCommRevA", (320, 480), b"\x01" * 6),
    ("revB-A01", "lcd_comm_rev_b", "LcdCommRevB", (320, 480), b"\xcaHELLO\x0a\x01\x00\xca"),
    ("revB-A12", "lcd_comm_rev_b", "LcdCommRevB", (320, 480), b"\xcaHELLO\x0a\x12\x00\xca"),
    ("revC-round", "lcd_comm_rev_c", "LcdCommRevC", (480, 480), b"chs_5inch.dev1_rom1.90\x00"),
    ("revC-5-rom88", "lcd_comm_rev_c", "LcdCommRevC", (480, 800), b"chs_5inch.dev1_rom1.88\x00"),
    ("revC-5-rom90", "lcd_comm_rev_c", "LcdCommRevC", (480, 800), b"chs_5inch.dev1_rom1.90\x00"),
    ("revC-8.8", "lcd_comm_rev_c", "LcdCommRevC", (480, 1920), b"chs_88inch.dev1_rom1.90"),
    ("revD", "lcd_comm_rev_d", "LcdCommRevD", (320, 480), b""),
    ("weAct", "lcd_comm_weact_a", "LcdCommWeActA", (320, 480), b""),
]

cases = []
for name, module, cls, (width, height), answer in PANELS:
    port = FakeSerial(answer)
    serial.Serial = lambda *_args, _port=port, **_kwargs: _port
    driver_module = importlib.import_module(f"library.lcd.{module}")
    if hasattr(driver_module, "Count"):
        driver_module.Count.Start = 0
    lcd = getattr(driver_module, cls)(com_port="FAKE", display_width=width, display_height=height)
    calls = []

    def record(call: str, *args: int) -> None:
        calls.append({"call": call, "args": list(args), **port.take()})

    lcd.InitializeComm()
    # The version question of the WeAct panel only fills a log line; the port leaves it out.
    if name == "weAct":
        port.take()
    else:
        record("init")
    lcd.ScreenOn()
    # Where the original sets a brightness of its own to switch the screen on, the port relies on the one that follows.
    if name.startswith(("revA", "revC")):
        record("screenOn")
    else:
        port.take()
    for level in (0, 40, 60, 100):
        lcd.SetBrightness(level)
        record("brightness", level)
    orientation = type(lcd.orientation)
    for code in range(4):
        lcd.SetOrientation(orientation(code))
        record("orientation", code)
        frame_width, frame_height = lcd.get_width(), lcd.get_height()
        # A tiny part, one that is longer than a block, one in the last corner, and the whole picture.
        parts = [(16, 24, 5, 3), (40, 101, 33, 9), (frame_width - 8, frame_height - 2, 8, 2)]
        # The original takes the wrong side of the 8.8" for the column of an update in portrait.
        if name == "revC-8.8" and code == 0:
            parts = []
        for part in [*parts, (0, 0, frame_width, frame_height)]:
            lcd.DisplayPILImage(picture(*part), *part)
            record("picture", *part)
    lcd.ScreenOff()
    record("screenOff")
    cases.append({"panel": name, "width": width, "height": height, "answer": answer.hex(), "calls": calls})

OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n", encoding="utf-8", newline="\n")
print(f"{OUT}: {sum(len(case['calls']) for case in cases)} calls of {len(cases)} panels")
