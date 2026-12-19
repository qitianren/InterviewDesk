import os, json, re, secrets, threading, sys, time, urllib.parse, webbrowser, http.client, shutil, traceback, subprocess
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from datetime import datetime
from contextlib import suppress
import review,speech
from review import Problem,Stop
ROOT=Path(__file__).resolve().parent
TEST="--test" in sys.argv
DATA=(ROOT.parent.parent/'work'/'test'/'records') if TEST else ROOT/'data'
DATA.mkdir(exist_ok=True,parents=True)
PORT=18428 if TEST else 18427
HOST="127.0.0.1:"+str(PORT)
URL="http://"+HOST
LOCK=threading.RLock()
TOKEN=secrets.token_urlsafe(30)
TASKS={}
ROUNDS=['初筛','一面','二面','三面','四面','五面','终面','HR 面','其他']
RESULTS=['待面试','等反馈','通过','未通过','已取消','已录用']
def encode(x):return json.dumps(x,ensure_ascii=False,separators=(',',':')).encode('utf-8')
def record_dir(id):
    if type(id)!=str or not re.fullmatch('[a-f0-9]{24}',id):raise Problem('面试编号无效。')
    return DATA/id
def read(id):
    path=record_dir(id)/"record.json"
    if not path.is_file():raise Problem("未找到这场面试，请刷新列表。")
    try:return json.loads(path.read_bytes())
    except ValueError:raise Problem("记录无法读取，请检查本机的 data 目录。")
def write(r):
    folder=record_dir(r['id']);folder.mkdir(exist_ok=True)
    r['revision']=r.get("revision",0)+1
    path=folder/'record.tmp'
    with path.open('wb') as f:
        f.write(encode(r));f.flush();os.fsync(f.fileno())
    path.replace(folder/'record.json')
def listing():
    items=[]
    for folder in DATA.iterdir():
        if not folder.is_dir() or not re.fullmatch('[a-f0-9]{24}',folder.name):continue
        try:r=read(folder.name)
        except Problem:continue
        item={k:r[k] for k in ['id','time','company','role','salary','round','result','revision','filename','error']}
        item.update(parts=len(r['segments']),hasReport=bool(r['report']),score=(r['report'] or {}).get("score"))
        items.append(item)
    return sorted(items,key=lambda r:r['time'],reverse=True)
def tasks():return {k:dict(t['info']) for k,t in TASKS.items()}
def required(o,k,n=100,allow_empty=False):
    if not isinstance(o.get(k),str) or len(o[k])>n or not allow_empty and not o[k].strip():
        raise Problem("请补全必填项，并检查输入长度。")
    return o[k].strip()
def fields(d):
    out={k:required(d,k) for k in ['time','company','role','round','result']}
    try:datetime.strptime(out['time'],'%Y-%m-%dT%H:%M')
    except ValueError:raise Problem("请填写有效的面试日期和时间。")
    if out['round'] not in ROUNDS or out['result'] not in RESULTS:raise Problem("请重新选择面试轮次和进展。")
    out['salary']=required(d,'salary',100,True)
    out['notes']=required(d,'notes',8000,True)
    return out
def check(r,d):
    if r['id'] in TASKS:raise Problem('这场面试正在处理中，请先停止任务或等待完成。')
    if str(r['revision'])!=str(d.get('revision')):raise Problem('其他窗口已更新本场内容，请刷新后再操作。')
def segs(d,r):
    s=d.get('segments')
    if not isinstance(s,list) or len(s)>6000:raise Problem('转写最多支持 6000 段。')
    output=[]
    for part in s:
        if not isinstance(part,dict):raise Problem("转写内容格式错误。")
        txt=required(part,'text',5000,True)
        who=required(part,'speaker',12)
        if not txt:continue
        start=part.get('start');end=part.get('end')
        if start is not None:
            if not isinstance(start,(int,float)) or not isinstance(end,(int,float)) or not 0<=start<=end<=r['duration']+0.1:
                raise Problem("转写时间超出了录音范围。")
        else:end=None
        output.append(dict(start=start,end=end,text=txt,speaker=who))
    if not output:raise Problem("请至少保留一段有效文字。")
    if sum(len(o['text']) for o in output)>200000:raise Problem("这场文字超过了 20 万字，建议分开复盘。")
    return output
def remove(path):
    with suppress(OSError):path.unlink(missing_ok=True)
def audio_worker(folder,n,progress,signal):
    proc=subprocess.Popen([str(Path(sys.executable).with_name('python.exe')),'-B','-X','utf8',str(ROOT/'transcribe.py'),str(folder),str(n)],
        cwd=ROOT,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
        creationflags=review.NO_WIN,env=review.environment())
    def watch():
        while proc.poll() is None:
            if signal.wait(.5):
                with suppress(OSError):proc.kill()
                return
    threading.Thread(target=watch,daemon=True).start()
    result=None
    try:
        for line in proc.stdout:
            try:x=json.loads(line)
            except ValueError:continue
            if isinstance(x,list) and len(x)==2:progress(*x)
            elif isinstance(x,dict):result=x
        proc.wait()
    finally:
        if proc.poll() is None:proc.kill();proc.wait()
        for tmp in folder.glob("convert_*"):
            if tmp.is_dir() and tmp.resolve().parent==folder.resolve() and not tmp.is_symlink():
                for part in ('listen.mp3','temp.pcm'):remove(tmp/part)
                with suppress(OSError):tmp.rmdir()
    if signal.is_set():raise Stop()
    if not result:raise Problem("本机转写进程意外结束，请检查文件或尝试不区分说话人。")
    if 'error' in result:raise Problem(result['error'])
    return result
def begin(r,kind,n=2):
    if TASKS:raise Problem('已有任务正在运行，请等当前任务结束再启动下一场。')
    if n not in (1,2,3,4):raise Problem("录音人数无效。")
    id=r['id'];signal=threading.Event()
    task={"cancel":signal,"info":{"kind":kind,"percent":1,"message":"正在准备","started":time.time()}}
    TASKS[id]=task
    def progress(p,s):
        with LOCK:task['info'].update(percent=p,message=s)
    def work():
        problem="";updates={}
        try:
            if kind=="audio":
                folder=record_dir(id)
                result=audio_worker(folder,n,progress,signal)
                if not signal.is_set():updates={**result,'report':None}
            else:
                report=review.evaluate(r,progress,signal)
                if not signal.is_set():updates=dict(report=report)
        except Stop:problem='任务已停止。'
        except Problem as e:problem=str(e)
        except Exception as e:
            problem=("转写中断" if kind=="audio" else "分析中断")+"（"+type(e).__name__+"）。已保留原始材料，请重试。"
            if TEST:traceback.print_exc()
        finally:
            with LOCK:
                try:
                    now=read(id)
                    if not signal.is_set():now.update(updates)
                    else:problem='已停止，本次未更新结果。'
                    now["error"]=problem
                    write(now)
                finally:TASKS.pop(id,None)
    threading.Thread(target=work,daemon=True).start()
def act(d):
    cmd=d.get('action');id=d.get('id','')
    if cmd=='list':return dict(items=listing(),tasks=tasks())
    if cmd=='create':
        r=dict(**fields(d),id=secrets.token_hex(12),duration=0,segments=[],filename="",report=None,error="",speakers=2)
        write(r);return r
    r=read(id)
    if cmd=='get':return {**r,"playable":(record_dir(id)/'listen.mp3').exists()}
    if cmd=='cancel':
        if id in TASKS:
            TASKS[id]['cancel'].set();TASKS[id]['info']['message']='正在安全停止…'
        return {}
    check(r,d)
    if cmd=='delete':
        folder=record_dir(id)
        if folder.resolve().parent!=DATA.resolve() or folder.is_symlink():raise Problem('无效目录。')
        try:shutil.rmtree(folder)
        except OSError:raise Problem("文件仍被占用，请暂停音频后再删除。")
        return {}
    if cmd=='edit':
        info=fields(d)
        if r["role"]!=info["role"] or r["round"]!=info["round"]:r['report']=None
        r.update(info)
    elif cmd=='forget':
        folder=record_dir(id)
        for path in [folder/'original',folder/'listen.mp3']:
            try:path.unlink(missing_ok=True)
            except OSError: raise Problem('录音还在使用，请暂停播放后重试。')
        r.update(filename="",error="")
    elif cmd=='segments':
        s=segs(d,r)
        if s!=r['segments']:r.update(segments=s,report=None,error='')
    elif cmd=='analyze':
        if not r['segments']:raise Problem("先上传录音转写或粘贴文字。")
        begin(r,'analyze');return {}
    elif cmd=='retry':
        if not r['filename']:raise Problem("请先选择录音。")
        n=d.get('speakers',2)
        if TASKS:raise Problem("已有任务在处理中。")
        if n not in (1,2,3,4):raise Problem("请选择正确的人数。")
        r.update(speakers=n,error="");write(r);begin(r,'audio',n);return {}
    else:raise Problem('不支持的操作。')
    write(r);return r
class Handler(BaseHTTPRequestHandler):
    server_version='InterviewDesk'
    def log_message(self,*a):pass
    def header(self,code,mime,size,extras=()):
        self.send_response(code)
        for k,v in [('Content-Type',mime),('Content-Length',str(size)),('Cache-Control','no-store'),
                    ('X-Content-Type-Options','nosniff'),('Referrer-Policy','no-referrer'),
                    ('Content-Security-Policy',"default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; media-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"),
                    ('Cross-Origin-Resource-Policy','same-origin'),*extras]:
            self.send_header(k,v)
        self.end_headers()
    def send(self,x,code=200,mime='application/json; charset=utf-8'):
        raw=x if isinstance(x,bytes) else encode(x)
        self.header(code,mime,len(raw))
        if raw:self.wfile.write(raw)
    def auth(self,post=False):
        if self.headers.get("Host")!=HOST:return False
        if not post and self.path=='/' and self.headers.get("Sec-Fetch-Mode")=="navigate" and self.headers.get("Sec-Fetch-Dest")=="document":
            return True
        if self.headers.get("Sec-Fetch-Site","none") not in ("none","same-origin"):return False
        if self.headers.get("Origin",URL)!=URL:return False
        if post and self.headers.get('X-Interview')!=TOKEN:return False
        return True
    def do_GET(self):
        try:
            path=urllib.parse.urlsplit(self.path).path
            if not self.auth():return self.send({},403)
            if path=="/ping":return self.send({"app":"interviewdesk"})
            if path=='/':
                html=(ROOT/'web/index.html').read_text('utf8').replace('@@TOKEN@@',TOKEN)
                return self.send(html.encode('utf8'),200,'text/html; charset=utf-8')
            if path in ('/app.js','/app.css','/demo.json'):
                return self.send((ROOT/'web'/path[1:]).read_bytes(),200,{'js':'text/javascript','css':'text/css','json':'application/json'}[path.split('.')[-1]]+'; charset=utf-8')
            if path.startswith('/audio/'):
                f=ROOT/'web/demo.mp3' if path=='/audio/demo' else record_dir(path.split('/')[-1])/'listen.mp3'
                if not f.is_file():return self.send({},404)
                with f.open('rb') as audio:
                    size=os.fstat(audio.fileno()).st_size;start=0;end=size-1
                    extra=[('Accept-Ranges','bytes')];code=200
                    if h:=self.headers.get('Range'):
                        m=re.fullmatch(r'bytes=(\d*)-(\d*)',h)
                        if not m:return self.send({},416)
                        if m[1]:start=int(m[1]);end=min(end,int(m[2] or end))
                        else:start=max(0,size-int(m[2] or 0))
                        if start>end:return self.send({},416)
                        code=206;extra.append(('Content-Range',f'bytes {start}-{end}/{size}'))
                    count=end-start+1
                    self.header(code,'audio/mpeg',count,extra)
                    audio.seek(start)
                    while count>0:
                        chunk=audio.read(min(262144,count))
                        if not chunk:break
                        self.wfile.write(chunk);count-=len(chunk)
                return
            self.send({},404)
        except (OSError,Problem):pass
    def upload(self,length,query):
        if not 0<length<=2*1024**3:raise Problem('文件为空或超过 2 GB。')
        params=dict(urllib.parse.parse_qsl(query))
        id=params.get('id');n=int(params.get('speakers','2'))
        if n not in (1,2,3,4):raise Problem("人数无效。")
        name=required(params,'name',320)
        with LOCK:
            if TASKS:raise Problem("已有任务在处理中。")
            r=read(id);check(r,params)
        folder=record_dir(id);stage=folder/(secrets.token_hex(8)+".upload")
        try:
            with stage.open('xb') as fp:
                while length:
                    b=self.rfile.read(min(256*1024,length))
                    if not b:raise Problem("导入中断，请重试。")
                    fp.write(b);length-=len(b)
            with LOCK:
                r=read(id);check(r,params)
                if TASKS:raise Problem("已有任务在处理中。")
                if r['filename'] or r['segments']:raise Problem('为保护已有资料，请为新录音单独新建一场面试。')
                stage.replace(folder/'original')
                r.update(filename=name,speakers=n,error="")
                write(r);begin(r,'audio',n)
        finally:remove(stage)
        return {}
    def do_POST(self):
        try:
            if not self.auth(True):return self.send({"error":"本地服务已重启，请刷新页面。"},403)
            length=int(self.headers.get('Content-Length','0'))
            path=urllib.parse.urlsplit(self.path)
            if path.path=='/upload':return self.send(self.upload(length,path.query))
            if path.path!='/api' or not 0<length<=4*1024*1024:raise Problem("请求无效或内容过长。")
            req=json.loads(self.rfile.read(length))
            if not isinstance(req,dict):raise Problem('无效请求。')
            if req.get('action')=='health':
                status=review.login()
                ready=all((speech.MODELS/f).is_file() for f in ['sense.onnx','tokens.txt','speaker.onnx','vad.onnx','seg.onnx'])
                return self.send(dict(codex=status,speech=ready))
            if req.get('action')=='exit':
                with LOCK:
                    if TASKS:raise Problem('请先等待任务结束，或停止后再退出。')
                    self.send({})
                    threading.Thread(target=self.server.shutdown,daemon=True).start();return
            with LOCK:response=act(req)
            self.send(response)
        except ConnectionError:pass
        except Problem as e:self.send({"error":str(e)},400)
        except Exception as e:
            if TEST:traceback.print_exc()
            self.send({"error":"操作未完成，请检查本机磁盘空间和文件权限，再刷新重试。"},500)

def main():
    try:server=ThreadingHTTPServer(('127.0.0.1',PORT),Handler)
    except OSError:
        conn=http.client.HTTPConnection('127.0.0.1',PORT,timeout=3)
        try:
            conn.request('GET','/ping')
            if json.loads(conn.getresponse().read(100)).get('app')=="interviewdesk":
                webbrowser.open(URL);return
        except Exception:pass
        raise Problem('端口已占用，请先关闭其他占用 18427 端口的程序。')
    with server:
        if '--no-open' not in sys.argv and not TEST:webbrowser.open(URL)
        server.serve_forever()
if __name__=="__main__":
    try:main()
    except Exception as e:
        if TEST:raise
        import ctypes
        ctypes.windll.user32.MessageBoxW(0,str(e),"面试复盘 · 启动失败",16)
