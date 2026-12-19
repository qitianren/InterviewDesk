"""Local decode, speaker segmentation, transcription. No network."""
from pathlib import Path
import os, re, itertools, tempfile, threading
from review import Stop, Problem
MODELS=Path(__file__).resolve().parent/"models"
SR=16000
def model(name): return str(MODELS/name)
def check(cancel):
    if cancel.is_set(): raise Stop()

def decode(source,pcm,mp3,progress,cancel):
    import av
    import numpy as np
    count=0
    try:
        with open(source,'rb') as file, av.open(file,options={'protocol_whitelist':'file,pipe','format_whitelist':'mov,mp4,m4a,3gp,3g2,mj2,mp3,wav,flac,ogg,matroska,webm,asf,aac,amr,aiff,caf,ape,ac3,mpc,mpeg,mpegts,wv'}) as inp, pcm.open("wb") as raw, av.open(str(mp3),'w',format='mp3') as out:
            if not inp.streams.audio:raise Problem('这个文件没有音轨，请选择包含语音的录音。')
            dst=out.add_stream("libmp3lame",rate=SR)
            dst.layout='mono';dst.bit_rate=64000
            resample=av.AudioResampler(format='s16',layout='mono',rate=SR)
            length=(inp.duration or 0)/av.time_base
            def consume(frame):
                nonlocal count
                frame.pts=count
                raw.write(frame.to_ndarray().tobytes())
                count+=frame.samples
                if count>SR*14400:raise Problem("当前单段录音最多支持 4 小时，请分段导入。")
                for packet in dst.encode(frame):out.mux(packet)
            for idx,frame in enumerate(inp.decode(audio=0)):
                if idx%128==0:
                    check(cancel)
                    progress(min(14,2+int(12*count/SR/max(1,length))),"本机解码录音 · "+str(int(count/SR))+" 秒")
                for f in resample.resample(frame): consume(f)
            for f in resample.resample(None):consume(f)
            for packet in dst.encode(None):out.mux(packet)
    except (Problem,Stop):raise
    except Exception as ex:raise Problem("无法读取该音频。请确认文件完整并尝试 MP3、M4A、WAV 或 MP4。") from ex
    if count<SR:raise Problem("录音不足 1 秒，无法识别。")
    return count

def voice_spans(x,cancel):
    import sherpa_onnx as sh
    cfg=sh.VadModelConfig()
    cfg.silero_vad.model=model('vad.onnx');cfg.silero_vad.threshold=0.40
    cfg.silero_vad.min_silence_duration=0.42;cfg.silero_vad.min_speech_duration=0.19
    cfg.silero_vad.max_speech_duration=18
    vad=sh.VoiceActivityDetector(cfg,buffer_size_in_seconds=60)
    spans=[]
    def drain():
        while not vad.empty():
            f=vad.front
            spans.append((f.start,min(len(x),f.start+len(f.samples)),-1));vad.pop()
    for off in range(0,len(x),512):
        check(cancel)
        vad.accept_waveform(x[off:off+512]);drain()
    vad.flush();drain()
    return spans

def diarizer(n):
    import sherpa_onnx as sh
    cfg=sh.OfflineSpeakerDiarizationConfig(
        segmentation=sh.OfflineSpeakerSegmentationModelConfig(
           pyannote=sh.OfflineSpeakerSegmentationPyannoteModelConfig(model=model('seg.onnx'),window_shift_ratio=0.25),num_threads=2),
        embedding=sh.SpeakerEmbeddingExtractorConfig(model=model("speaker.onnx"),num_threads=3),
        clustering=sh.FastClusteringConfig(num_clusters=n,threshold=0.49),
        min_duration_on=0.23,min_duration_off=0.37)
    if not cfg.validate():raise Problem("说话人模型异常，请检查 models 文件夹。")
    return sh.OfflineSpeakerDiarization(cfg)

def distinct_voices(x,spans,extractor):
    # Compare sustained turns instead of forcing labels on a single voice.
    import numpy as np
    means=[]
    for who in sorted({z[2] for z in spans}):
        candidates=sorted(((a,b) for a,b,sp in spans if sp==who and b-a>SR*1.1),key=lambda k:k[0]-k[1])[:3]
        row=[]
        for a,b in candidates:
            st=extractor.create_stream()
            st.accept_waveform(SR,x[a:min(b,a+SR*5)])
            st.input_finished()
            if not extractor.is_ready(st):continue
            v=np.asarray(extractor.compute(st))
            row.append(v/(np.linalg.norm(v)+1e-9))
        if row:
            v=np.mean(row,axis=0);means.append(v/(np.linalg.norm(v)+1e-9))
    if len(means)<2:return False
    return min(float(a@b) for a,b in itertools.combinations(means,2))<.80

def speaker_spans(x,n,diar,report,cancel,extractor=None):
    def cb(a,b):
        report(a/max(1,b)*.5)
        return int(cancel.is_set())
    if diar and len(x)>SR*4:
        try:
            result=diar.process(x,callback=cb)
            check(cancel)
            a=[(max(0,int(y.start*SR)),min(len(x),int(y.end*SR)),int(y.speaker)) for y in result.sort_by_start_time() if y.end-y.start>0.17]
            if a and (not extractor or distinct_voices(x,a,extractor)):
                return a
        except Stop:raise
        except Exception:pass
    return voice_spans(x,cancel)

def cuts(x,spans):
    import numpy as np
    blocks=[]
    for a,b,sp in spans:
        if b<=a:continue
        if blocks:
            last=blocks[-1]
            if sp==last[2] and (a-last[1])<0.44*SR and b-last[0]<SR*18:
                last[1]=max(last[1],b);continue
            if a<last[1] and b>last[1]:
                a=last[1]=(last[1]+a)//2
            elif b<=last[1]:continue
        blocks.append([a,b,sp])
    for idx,(a,b,sp) in enumerate(blocks):
        while b-a>SR*21:
            pos=a+SR*12
            quiet=np.square(x[pos:pos+SR*7].reshape(-1,800)).mean(axis=1).argmin()
            mid=int(pos+quiet*800+400)
            yield a,mid,sp
            a=mid
        yield a,b,sp

def recognize(pcm,total,n,progress,cancel):
    import numpy as np
    import sherpa_onnx as sh
    check(cancel);progress(15,"载入本地语音模型")
    recog=sh.OfflineRecognizer.from_sense_voice(model=model('sense.onnx'),tokens=model('tokens.txt'),language="auto",use_itn=True,num_threads=4)
    diar=diarizer(n) if n>1 else None
    extractor=sh.SpeakerEmbeddingExtractor(sh.SpeakerEmbeddingExtractorConfig(model=model('speaker.onnx'),num_threads=2)) if diar else None
    out=[]
    # Bound peak memory, leave long interviews in small reviewable blocks.
    window=SR*360
    with pcm.open("rb") as file:
        start=0;block=0
        while start<total:
            block+=1;check(cancel)
            file.seek(start*2)
            x=np.frombuffer(file.read((window+SR*4)*2),dtype='<i2').astype('float32')/32768
            if start+len(x)<total:
                lowest=np.square(x[window:window+SR*4].reshape(-1,1600)).mean(axis=1).argmin()
                x=x[:window+int(lowest)*1600+800]
            level=np.percentile(abs(x[::31]),99.7)
            if .00008<level<.24:x=np.clip(x*min(15,.35/level),-1,1)
            def update(f,phase="区分说话人"):
                progress(min(98,int(16+82*(start+len(x)*f)/total)),f"{phase} · 已识别 {len(out)} 段")
            update(0)
            parts=list(cuts(x,speaker_spans(x,n,diar,update,cancel,extractor)))
            for i,(a,b,sp) in enumerate(parts):
                check(cancel)
                update(.5+.5*i/len(parts),"本地转写")
                left=max(0,a-1600,parts[i-1][1] if i>0 else 0)
                right=min(len(x),b+2000,parts[i+1][0] if i+1<len(parts) else len(x))
                samples=x[left:right]
                if len(samples)<SR*.15:continue
                stream=recog.create_stream()
                stream.accept_waveform(SR,np.pad(samples,(1000,2400)))
                recog.decode_stream(stream)
                txt=re.sub(r'<\|[^>]*?\|>','',stream.result.text).strip()
                if not re.search(r'\w',txt):continue
                speaker=(chr(65+sp)+(str(block) if total>window+4*SR else "")) if sp>=0 else "待辨认"
                out.append(dict(start=round((start+a)/SR,2),end=round((start+b)/SR,2),speaker=speaker,text=txt))
            start+=len(x)
    if not out: raise Problem("没有检测到清晰语音。请确认录音内容，或手动粘贴转写。")
    return out

def transcribe(source,playfile,n,progress,cancel):
    if not all((MODELS/f).is_file() for f in ['sense.onnx','tokens.txt','seg.onnx','speaker.onnx','vad.onnx']):
        raise Problem("缺少语音模型。请确认程序目录完整，再重新转写。")
    with tempfile.TemporaryDirectory(dir=source.parent,prefix="convert_") as temp:
        raw=Path(temp)/"temp.pcm";audio=Path(temp)/"listen.mp3"
        total=decode(source,raw,audio,progress,cancel)
        check(cancel)
        audio.replace(playfile)
        segs=recognize(raw,total,n,progress,cancel)
        return dict(duration=round(total/SR,2),segments=segs)
