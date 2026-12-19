"""Run native audio processing in an isolated local worker."""
import json, sys, threading
from pathlib import Path
import speech
from review import Problem

def report(p,message):
    print(json.dumps([p,message],ensure_ascii=True),flush=True)
if __name__=='__main__':
    folder=Path(sys.argv[1]).resolve()
    try:
        data=speech.transcribe(folder/'original',folder/'listen.mp3',int(sys.argv[2]),report,threading.Event())
        print(json.dumps(data,ensure_ascii=True),flush=True)
    except Problem as error:
        print(json.dumps({'error':str(error)},ensure_ascii=True),flush=True)
    except Exception as error:
        print(json.dumps({'error':'语音处理未完成（'+type(error).__name__+'）。请检查音频并重试。'},ensure_ascii=True),flush=True)
