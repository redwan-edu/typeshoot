"""Downloads the recorded human movement used for the zombies: 36 files taken out of 100STYLE.zip (66 MB of 1.5 GB).

The 100STYLE Dataset by Ian Mason, Sebastian Starke and Taku Komura, CC BY 4.0: https://zenodo.org/records/8127870
Usage: python tools/movement/fetch.py    (skips files that are already there)
"""
import http.client
import io
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

URL = "https://zenodo.org/api/records/8127870/files/100STYLE.zip/content"
SIZE = 1468515354
OUT = Path(__file__).resolve().parents[2] / "assets-source" / "movement"
STYLES = {
    "Zombie": "FW FR ID", "DragLeftLeg": "FW", "DragRightLeg": "FW", "LimpLeft": "FW", "LimpRight": "FW",
    "Drunk": "FW FR ID", "WildArms": "FR", "WildLegs": "FR", "Rushed": "FR",
    "BentForward": "FW ID", "PendulumHands": "FW ID", "Swat": "FW ID", "March": "FW", "Stiff": "FW ID",
    "Heavyset": "FW ID", "WideLegs": "FW ID", "LeanBack": "FW", "BigSteps": "FW ID", "SwingShoulders": "FW ID",
    "Robot": "FW", "Old": "FW ID",
}
FILES = [f"100STYLE/{s}/{s}_{k}.bvh" for s, kinds in STYLES.items() for k in kinds.split()] + ["100STYLE/Frame_Cuts.csv", "100STYLE/Dataset_List.csv"]


def part(start, count):
    """Some bytes of the zip. Waits when the website asks for fewer requests."""
    request = urllib.request.Request(URL, headers={"Range": f"bytes={start}-{start + count - 1}"})
    for _ in range(6):
        try:
            with urllib.request.urlopen(request, timeout=60) as reply:
                if reply.status != 206:
                    raise SystemExit("The website no longer sends parts of files.")
                return reply.read()
        except http.client.IncompleteRead:
            print("The connection dropped, trying again", flush=True)
            time.sleep(3)
        except urllib.error.HTTPError as error:
            if error.code != 429:
                raise
            wait = min(60, int(error.headers.get("Retry-After") or 15))
            print(f"The website is busy, waiting {wait} s", flush=True)
            time.sleep(wait)
    raise SystemExit("The website is still busy. Run this again later: finished files are kept.")


class Remote(io.RawIOBase):
    """A file on a website that can be read in parts."""

    at = 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.at

    def seek(self, offset, whence=0):
        self.at = (0, self.at, SIZE)[whence] + offset
        return self.at

    def readinto(self, into):
        count = min(len(into), SIZE - self.at)
        if count <= 0:
            return 0
        data = part(self.at, count)
        into[: len(data)] = data
        self.at += len(data)
        return len(data)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    missing = [name for name in FILES if not (OUT / Path(name).name).exists()]
    if missing:
        with zipfile.ZipFile(io.BufferedReader(Remote(), 1 << 20)) as z:
            for name in missing:
                data = z.read(name)  # also checks the file against the zip's checksum
                (OUT / Path(name).name).write_bytes(data)
                print(f"{Path(name).name}  {len(data) / 1e6:.1f} MB", flush=True)
    print(f"{len(FILES)} files in {OUT}")


if __name__ == "__main__":
    main()
