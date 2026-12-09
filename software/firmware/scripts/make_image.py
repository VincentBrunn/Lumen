# Post-build step for env:esp32s3: writes the browser-flashable image.
#
#   firmware/image/pm-firmware.bin   bootloader + partition table + boot_app0
#                                    + app merged into one file, flashed at 0x0
#   firmware/image/pm-boot.bin,      the merged image cut around the NVS
#   firmware/image/pm-app.bin        partition (see split_around_nvs)
#   firmware/image/manifest.json     esp-web-tools manifest naming those two
#
# esptool comes with the PlatformIO platform (package tool-esptool); nothing
# is downloaded here.
import json
import os
import re

Import("env")  # noqa: F821  (SCons construction environment)

PROJECT_DIR = env.subst("$PROJECT_DIR")  # noqa: F821
IMAGE_DIR = os.path.join(PROJECT_DIR, "image")
IMAGE_NAME = "pm-firmware.bin"


def fw_version():
    header = os.path.join(PROJECT_DIR, "lib", "pm_config", "src", "pm_config.h")
    with open(header, encoding="utf-8") as f:
        m = re.search(r'FW_VERSION\s*=\s*"([^"]+)"', f.read())
    return m.group(1) if m else "0.0.0"


def split_around_nvs(merged_path):
    """Cut the merged image into [0, nvs) and [nvs end, end); return [(file, offset)]."""
    import struct

    with open(merged_path, "rb") as f:
        data = f.read()
    nvs = None
    table = data[0x8000:0x8C00]
    for i in range(0, len(table), 32):
        e = table[i:i + 32]
        if e[:2] != b"\xaa\x50":
            break
        ptype, subtype = e[2], e[3]
        off, size = struct.unpack("<II", e[4:12])
        if ptype == 1 and subtype == 2:  # data / nvs
            nvs = (off, size)
    if nvs is None or nvs[0] % 0x1000 or nvs[1] % 0x1000:
        print("make_image: no 4 KB aligned NVS partition in the table")
        env.Exit(1)  # noqa: F821
    start, end = nvs[0], nvs[0] + nvs[1]
    head, tail = data[:start], data[end:]
    # The slices plus an 0xFF gap must give back the merged image exactly.
    assert head + b"\xff" * (end - start) + tail == data, "NVS area of the merged image is not blank"
    out = [("pm-boot.bin", 0, head), ("pm-app.bin", end, tail)]
    for name, _, blob in out:
        with open(os.path.join(IMAGE_DIR, name), "wb") as f:
            f.write(blob)
    print("make_image: flash parts pm-boot.bin @0x0 (%d bytes), pm-app.bin @0x%X (%d bytes); NVS 0x%X..0x%X left alone"
          % (len(head), end, len(tail), start, end))
    return [(name, off) for name, off, _ in out]


def make_image(source, target, env):
    os.makedirs(IMAGE_DIR, exist_ok=True)
    out = os.path.join(IMAGE_DIR, IMAGE_NAME)
    app = os.path.join(env.subst("$BUILD_DIR"), env.subst("${PROGNAME}.bin"))

    # FLASH_EXTRA_IMAGES holds (offset, path) for the bootloader, the
    # partition table and boot_app0; the app goes at ESP32_APP_OFFSET.
    parts = []
    for offset, path in env.get("FLASH_EXTRA_IMAGES", []):
        parts += [str(offset), env.subst(str(path))]
    parts += [env.subst("$ESP32_APP_OFFSET"), app]

    board = env.BoardConfig()
    cmd = [
        env.subst("$OBJCOPY"),  # the esptool binary shipped with the platform
        "--chip", board.get("build.mcu", "esp32s3"),
        "merge-bin",
        "--output", out,
        "--flash-mode", env.subst("${__get_board_flash_mode(__env__)}"),
        "--flash-freq", env.subst("${__get_board_f_image(__env__)}"),
        "--flash-size", board.get("upload.flash_size", "4MB"),
    ] + parts
    quoted = " ".join('"%s"' % c for c in cmd)
    rc = env.Execute(quoted)
    if rc:
        print("make_image: merge-bin FAILED (%s)" % rc)
        env.Exit(1)

    # The browser flasher writes every byte of every part it is given, and
    # merge-bin pads the gaps with 0xFF, so flashing the merged file at 0x0
    # would also wipe the NVS partition (the stored flips and servo limits).
    # The manifest therefore names two slices of the merged image that skip
    # NVS, the same areas `pio run -t upload` writes. The merged file stays
    # for esptool use (it erases the stored settings: README says so).
    parts = split_around_nvs(out)

    # Skipping NVS alone is not enough: the firmware does not speak Improv
    # Serial, and for such a board esp-web-tools 10.5 erases the WHOLE chip
    # before writing (install-dialog.js _renderDashboardNoImprov ->
    # _startInstall(true) -> flash.js esploader.eraseFlash()) unless the
    # manifest sets new_install_prompt_erase. With it set, the flasher asks
    # first with an "Erase device" checkbox that starts unticked, and an
    # unticked box installs with erase=false. Keep this True.
    manifest = {
        "name": "Palpation Mapper firmware",
        "version": fw_version(),
        "new_install_prompt_erase": True,
        "builds": [
            {
                "chipFamily": "ESP32-S3",
                "parts": [{"path": name, "offset": off} for name, off in parts],
            }
        ],
    }
    with open(os.path.join(IMAGE_DIR, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")
    print("make_image: wrote %s (%d bytes) and manifest.json"
          % (out, os.path.getsize(out)))


env.AddPostAction("$BUILD_DIR/${PROGNAME}.bin", make_image)  # noqa: F821
