from pathlib import Path
import hashlib
from urllib.request import urlretrieve

models = Path(__file__).resolve().parent / "models"
files = [
    ("speaker.onnx", "f1ee61be04000b50392a63442e5dd9feaea7e81dddd494d3647cf1c3d88a1498",
     "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx"),
    ("sense.onnx", "c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51",
     "https://modelscope.cn/models/WEAAEW/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/master/model.int8.onnx"),
]

def matches(path, digest):
    if not path.is_file():
        return False
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest() == digest

if __name__ == "__main__":
    for name, digest, url in files:
        target = models / name
        if matches(target, digest):
            continue
        print("Downloading", name, flush=True)
        temp = target.with_suffix(".part")
        urlretrieve(url, temp)
        if not matches(temp, digest):
            raise ValueError("Checksum mismatch for " + name)
        temp.replace(target)
