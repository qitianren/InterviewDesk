'use strict';
const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],token=$('meta[name=token]').content;
const esc=s=>String(s??'').replace(/[&<>"']/g,v=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[v]));
const icons={add:'M12 4v16M4 12h16',wave:'M3 10v4m4-8v12m5-15v18m5-13v8m4-6v4',play:'M6 4v16l14-8Z',edit:'m4 16 12-12 4 4L8 20l-5 1zm9-9 4 4M14 20h7',copy:'M9 9h12v12H9ZM15 5V3H3v12h2',cal:'M4 5h16v16H4ZM8 3v4m8-4v4M4 10h16',down:'m6 9 6 6 6-6',money:'m6 4 6 7 6-7M5 11h14M5 15h14M12 11v10',download:'M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5',chat:'M4 4h16v13H9l-5 4ZM8 9h8m-8 4h5',lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',doc:'M6 3h8l5 5v13H5V3ZM14 3v6h5m-10 4h6m-6 4h6',arrow:'M4 12h16m-7-7 7 7-7 7',ok:'m4 12 5 5L20 6',upload:'M12 16V3M7 8l5-5 5 5M4 15v6h16v-6',clock:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2'};
const icon=k=>`<svg class="icon" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="${icons[k]}"/></svg>`;
const b=(a,t,c='outline',i='',v='')=>`<button type="button" class="${c}" data-do="${a}" data-v="${esc(v)}">${i?icon(i):''}${esc(t)}</button>`;
const opts=(a,v)=>a.map(x=>`<option value="${esc(x)}" ${x===v?'selected':''}>${esc(x)}</option>`).join('');
const rounds=['初筛','一面','二面','三面','四面','五面','终面','HR 面','其他'],results=['待面试','等反馈','通过','未通过','已取消','已录用'];
const names=['切题程度','准确与逻辑','具体程度','表达结构'],keys=['focus','accuracy','detail','structure'];
const dayTime=()=>{let d=new Date();d.setMinutes(d.getMinutes()+30-d.getMinutes()%30-d.getTimezoneOffset());return d.toISOString().slice(0,16)};
const stamp=t=>{if(t==null)return '';let s=Math.floor(t);return [s>=3600?Math.floor(s/3600):null,Math.floor(s/60)%60,s%60].filter(x=>x!==null).map(n=>String(n).padStart(2,'0')).join(':')};
const dateText=t=>t.replace('T',' ').replace(/^(\d+)-(\d+)-(\d+)/,'$1 年 $2 月 $3 日');
let items=[],tasks={},current=null,tab='',dirty=false,requestSeq=0,afterConfirm,notifyTimer,sending=false,formChanged=false,health={},stopped=false;
let viewMode='all',page=0,queryTerm='',draft=[],stopAt=null;
const dialog=$('#dialog'),main=$('#main');
function toast(msg){let x=$('#toast');x.textContent=msg;x.hidden=false;clearTimeout(notifyTimer);notifyTimer=setTimeout(()=>x.hidden=true,3200)}
function msg(t){let x=$('#formError');if(dialog.open&&x){x.textContent=t;x.hidden=false;x.scrollIntoView({block:'center'})}else toast(t)}
const api=async(action,params={})=>{
 let resp;
 try{resp=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json','X-Interview':token},body:JSON.stringify({action,...params})})}
 catch{throw Error('本地服务没有响应，请重新启动面试复盘。')}
 const data=await resp.json();if(!resp.ok)throw Error(data.error||'操作未完成。');return data
};
const ref=()=>({id:current.id,revision:current.revision});
function modal(title,body,footer=''){
 formChanged=false;
 dialog.innerHTML=`<div class="dhead spread"><h2 id="dialogTitle">${esc(title)}</h2>${b('close','关闭','link sm')}</div><div class="dcontent">${body}<div class="note problem mt" hidden role="alert" id="formError"></div></div>${footer?`<div class="dfoot spread">${footer}</div>`:''}`;
 if(!dialog.open)dialog.showModal();dialog.scrollTop=0
}
function confirmBox(title,prompt,label,callback,danger=false){
 afterConfirm=callback;modal(title,`<p class="pre">${esc(prompt)}</p>`,b('close','返回')+b('confirm',label,danger?'outline danger':'main'))
}
function closeBox(){if(formChanged&&!window.confirm('放弃本次未保存的修改？'))return;dialog.close();formChanged=false}
dialog.addEventListener('cancel',e=>{e.preventDefault();closeBox()});
dialog.addEventListener('input',e=>{if(e.target.closest('#editForm,#pasteForm'))formChanged=true});
function guard(){
 if(sending){toast('正在向本机导入，请稍候。');return false}
 if(dirty&&!confirm('转写有改动尚未保存，确定放弃改动？'))return false;
 dirty=false;return true
}
function persistId(id){
 try{localStorage.setItem('interview.current',id||'')}catch{}
}
function isDemo(){return current?.id==='demo'}
const art=()=>`<svg class="art" aria-hidden="true" viewBox="0 0 350 300" fill="none">
<circle cx="173" cy="150" r="143" stroke="#397165" stroke-dasharray="3 8"/><circle cx="173" cy="150" r="116" stroke="#396e60"/><circle cx="173" cy="150" r="91" fill="#195046"/><path d="M2 151H344" stroke="#508477" stroke-dasharray="2 7"/>
${[8,23,37,22,60,39,74,115,64,39,98,154,90,56,81,115,61,39,82,53,27,42,18,8].map((h,i)=>`<path d="M${22+13*i} ${150-h/2}v${h}" stroke="${i>=10&&i<=14?'#ffc777':i<6||i>18?'#65a28e':'#9cdabc'}" stroke-width="6" stroke-linecap="round"/>`).join('')}
<path d="M171 45V251" stroke="#f4c47d" stroke-width="1.6"/><circle cx="171" cy="45" r="5" fill="#f8bd69"/><g transform="translate(204,43) rotate(9)"><rect width="87" height="47" rx="13" fill="#e7f5e7"/><path d="M17 17H66M17 29H49" stroke="#246b57" stroke-width="5" stroke-linecap="round"/><path d="M18 39v18l20-17" fill="#e7f5e7"/></g>
<g transform="translate(57,207) rotate(-8)"><rect width="85" height="46" rx="13" fill="#ffca80"/><path d="M62 34v24L45 40" fill="#ffca80"/><path stroke="#885123" d="M19 23h1m20 0h1m20 0h1" stroke-width="8" stroke-linecap="round"/></g></svg>`;
function empty(){
 return `<section class="hero">${art()}<span class="tag">下一站　/　面试复盘</span>
 <h1>回听这场面试，<br>练好<em>下一次回答。</em></h1>
 <p>导入录音，逐题对照原话和建议，写好下次能直接说出口的回答。</p>
 <div class="actions">${b('add','记录一场面试','main','add') }${b('sample','看示例报告','link','doc')}</div></section>
 <div class="steps">${[['wave','录音转文字','音频留在电脑上。按时间回听，核对双方说了什么。'],['doc','逐题复盘','查看每题的分数、亮点、失分点和具体建议。'],['chat','练习口播','把同一道题换个说法，练一遍下次可以怎么答。']].map(([i,t,p])=>`<section class="card"><div class="tile">${icon(i)}</div><h3>${t}</h3><p>${p}</p></section>`).join('')}</div>
 <div class="privacy">${icon('lock')}录音只在本地处理。你确认后，工具才会把岗位、轮次和转写文字发给 Codex。</div>`
}
function library(){
 $('#count').textContent=items.length;
 const q=$('#search').value.trim().toLowerCase(),rd=$('#round').value,res=$('#result').value;
 const a=items.filter(i=>(i.company+' '+i.role).toLowerCase().includes(q)&&(!rd||rd===i.round)&&(!res||res===i.result));
 let month='',out='';
 for(const r of a){
 const m=r.time.slice(0,7);
 if(m!==month){out+=`<div class="month">${m.replace('-',' 年 ')} 月</div>`;month=m}
 const task=tasks[r.id],state=task?(task.kind==='audio'?'转写 '+task.percent+'%':'分析中'):r.error?'请检查':r.hasReport?(r.score==null?'待核实':r.score+' 分'):r.parts?'待复盘':r.result;
 out+=`<button class="rec ${r.id===current?.id?'active':''}" data-do="open" data-v="${r.id}"><div class="spread"><b>${esc(r.company)}</b><span class="tag ${task||r.error?'orange':r.hasReport?'green':''}">${state}</span></div>
 <span>${esc(r.role)}　${esc(r.round)}</span><span class="tiny">${r.time.slice(5).replace('T','　')}${r.hasReport||r.parts||task?'　'+esc(r.result):''}</span></button>`
 }
 $('#records').innerHTML=out||`<div class="empty">${items.length?'没有找到相符的面试。<br>'+b('clear','清除筛选','link sm'):'面试按日期排列在这里。<br>同一家公司的每轮面试单独记录。'}</div>`;
}
async function refresh(){
 const data=await api('list');items=data.items;tasks=data.tasks;library()
}
async function choose(id,section='',scroll=true){
 const seq=++requestSeq;
 const r=!id?null:id==='demo'?await (await fetch('/demo.json')).json():await api('get',{id});
 if(seq!==requestSeq)return;
 current=r;dirty=false;draft=structuredClone(r?.segments||[]);page=0;viewMode='all';queryTerm='';stopAt=null;
 tab=r?(section||(r.report?'overview':'text')):'';if(!r?.report)tab='text';
 persistId(id==='demo'?'':id);
 library();draw();
 if(scroll){if(innerWidth<=840&&id)main.scrollIntoView({block:'start'});else window.scrollTo(0,0)}
}
function clearFilter(){$('#round').value=$('#result').value=$('#search').value='';library()}
async function fresh(id,section,scroll=false){await refresh();await choose(id,section,scroll)}
function recordForm(editing){
 let r=editing?current:{company:'',role:'',salary:'',round:'一面',result:'待面试',time:dayTime(),notes:''};
 const input=(t,k,placeholder,req=false)=>`<label>${t}${req?' *':''}<input name="${k}" type="${k==='time'?'datetime-local':'text'}" placeholder="${placeholder}" value="${esc(r[k])}" maxlength="100" ${req?'required':''}></label>`;
 const content=`<form id="editForm" class="dual" autocomplete="off">
 ${input('公司','company','公司名称',true)}${input('岗位','role','岗位名称',true)}
 ${input('面试时间','time','',true)}${input('薪资范围','salary','例如 15–20K · 14 薪')}
 <label>面试轮次<select name="round">${opts(rounds,r.round)}</select></label>
 <label>面试结果<select name="result">${opts(results,r.result)}</select></label>
 <label class="full">个人备注<textarea name="notes" maxlength="8000" rows="3" placeholder="面试官反馈、自己想补充的细节等。备注仅在本机保存。">${esc(r.notes)}</textarea></label>
 ${editing&&current.report?'<p class="full tiny">如果修改岗位或轮次，原报告将失效。录音和转写保留，可重新分析。</p>':''}
 </form>`;
 modal(editing?'编辑面试':'新建面试',content,`${editing?b('delete','删除这场','danger sm'):'<small>每一轮单独记录</small>'}<button class="main" type="submit" form="editForm">${editing?'保存修改':'保存并添加录音'}</button>`);
 $('#editForm').onsubmit=async e=>{
 e.preventDefault();
 try{
 const d=Object.fromEntries(new FormData(e.target));let r=await api(editing?'edit':'create',{...(editing?ref():{}),...d});
 formChanged=false;dialog.close();clearFilter();await fresh(r.id,'',true);toast(editing?'修改已保存':'已记录，可以现在导入录音，也可以面试后再来。')
 }catch(err){msg(err.message)}
 };
 $('#editForm input').focus()
}
function heading(){
 const r=current,isBusy=!!tasks[r.id];
 return `${isDemo()?`<div class="spread note gold mb"><span>合成录音示例 · 查看不消耗额度，不计入你的记录</span>${b('add','新建面试','outline sm','add')}</div>`:''}
 <div class="card info"><div class="spread"><div class="row title"><h1>${esc(r.company)}</h1><span class="tag green">${esc(r.round)}</span><span class="tag">${esc(r.result)}</span></div>
 <div class="buttons">${!isBusy&&!isDemo()?b('edit','编辑','link sm','edit'):''}${r.report?b('export','导出报告','outline sm','download'):''}</div></div>
 <div class="role">${esc(r.role)}</div><div class="meta"><span>${icon('cal')}${dateText(r.time)}</span><span>${icon('money')}${esc(r.salary||'薪资未记录')}</span>${r.duration?`<span>${icon('clock')}录音 ${stamp(r.duration)}</span>`:''}</div>
 ${r.notes?`<details class="mt"><summary>个人备注</summary><p class="pre note">${esc(r.notes)}</p></details>`:''}
 <nav class="tabrow">${[['overview','复盘概览'],['qa','逐题点评'],['text','录音与转写']].map(([id,t])=>`<button class="${tab===id?'on':''}" data-do="tab" data-v="${id}">${t}${id==='qa'&&r.report?'<small>'+r.report.pairs.length+'</small>':''}</button>`).join('')}</nav></div>`
}
function progress(){
 const job=tasks[current.id];
 if(!job)return '';
 return `<div class="card mt"><div class="spread"><h3 id="progressMsg">${esc(job.message)}</h3>${b('cancel','停止','link sm')}</div><div class="row"><progress class="spacer" id="progress" max="100" ${job.kind==='audio'?'value="'+job.percent+'"':''}></progress><small id="pct">${job.kind==='audio'?job.percent+'%':'已用时 '+stamp(Math.max(0,Date.now()/1000-job.started))}</small></div><p class="tiny">${job.kind==='audio'?'仅在本机处理。录音越长，所需时间越久。':'正在使用 ChatGPT 账号的 Codex 额度。'} 期间可切换其他记录，请保持电脑运行。</p></div>`
}
function draw(){
 if(!current){main.innerHTML=empty();return}
 const r=current,audio=$('#player'),time=audio?.currentTime||0;
 main.innerHTML=heading()+progress()+(!tasks[r.id]&&r.error?`<div class="note problem mt">${esc(r.error)}</div>`:'')+
 (r.playable?`<div class="player mt"><div class="row"><b class="spacer">${icon('wave')}　${esc(r.filename)}</b><button class="link sm" data-do="speed" id="speed">1.0×</button></div><audio id="player" controls preload="metadata" src="/audio/${r.id}?v=${r.revision}"></audio></div>`:'')+
 `<div id="body" class="mt"></div>`;
 if($('#player')){
 let player=$('#player');if(audio?.src===player.src)player.currentTime=time;
 player.ontimeupdate=()=>{if(stopAt!==null&&player.currentTime>=stopAt){stopAt=null;player.pause()}};
 player.onpause=()=>stopAt=null;player.onseeking=()=>{if(stopAt!==null&&player.currentTime>stopAt)stopAt=null}
 }
 drawBody()
}
function drawBody(){
 const p=current.report;
 $('#body').innerHTML=tab==='text'?transcript():!p?`<div class="card empty">${tasks[current.id]?'任务完成后，这里会显示报告。':'还没有复盘报告。请先添加录音或文字，核对后开始分析。'}<br>${b('tab','查看录音与转写','link','arrow','text')}</div>`:tab==='overview'?overview(p):qa(p);
 all('.tabrow button').forEach(el=>el.classList.toggle('on',el.dataset.v===tab));
 if(tab==='text')bindDrop();
}

const bullets=(list,ordered=false)=>`<${ordered?'ol':'ul'} class="list">${list.map(x=>`<li>${esc(x)}</li>`).join('')}</${ordered?'ol':'ul'}>`;
function overview(p){
 const low=p.pairs.map((x,i)=>({...x,index:i})).filter(x=>x.score!=null).sort((a,b)=>a.score-b.score)[0];
 return `<div class="stack"><section class="card"><div class="scoregrid"><div class="ring" style="--n:${p.score??0}"><div><b>${p.score??'—'}</b><small>综合评分</small></div></div>
 <div><div class="spread"><h2>本场表现</h2><small>${p.pairs.length} 道题 · ${p.scored} 道计分</small></div>
 ${p.dims.length?`<div class="dims">${p.dims.map((x,i)=>`<div><div class="spread tiny"><span>${names[i]}</span><b>${x}</b></div><progress aria-label="${names[i]}" value="${x}" max="100"></progress></div>`).join('')}</div>`:'<p class="sub mt">没有足够清楚的回答可以评分，请先检查转写。</p>'}</div></div>
 <hr><div class="spread mb"><h2>面试总结</h2>${b('tab','逐题查看','link sm','arrow','qa')}</div><p class="roundup pre">${esc(p.summary)}</p>
 ${p.pairs.length>p.scored?`<div class="note gold mt">有 ${p.pairs.length-p.scored} 道题的录音或回答不完整，未纳入评分。${b('uncertain','查看待核实','link sm')}</div>`:''}
 <details class="mt"><summary>分数怎么算？</summary><div class="note">每题的四个维度分别评 0 到 5 分，相加后乘 5，得到百分制分数。总分是所有可评分问题的平均分，四舍五入到整数。3 分表示基本合格，5 分表示准确、清晰、完整。评分是练习参考，不代表录用概率。</div></details>
 </section>
 <div class="dual"><section class="card"><h3 class="green">答得好的地方</h3>${bullets(p.strengths)||''}${p.strengths.length?'':'<p class="sub">暂无充分依据。</p>'}</section>
 <section class="card low"><h3 class="orange">优先改进</h3>${bullets(p.improvements)}${p.improvements.length?'':'<p class="sub">暂无充分依据。</p>'}</section></div>
 <section class="card prac"><h3>下次面试前这样练</h3>${bullets(p.practice,true)}
 ${low?`<div class="actions">${b('focus','练习第 '+(low.index+1)+' 题的口播稿','main sm','chat',low.index)}</div>`:''}</section>
 <div class="spread tiny"><span>由 Codex 根据转写生成 · ${esc(p.created)}</span>${isDemo()||tasks[current.id]?'':b('analyze','重新分析','link sm')}</div></div>`
}
function segmentText(ids){return ids.map(n=>current.segments[n-1]?.text).filter(Boolean).join(' ')}
function sound(ids,label='回听'){
 if(!current.playable)return '';
 const rows=ids.map(n=>current.segments[n-1]).filter(s=>s&&s.start!=null);
 if(!rows.length)return '';
 return b('listen',label+' '+stamp(rows[0].start),'outline sm','play',rows[0].start+','+rows.at(-1).end)
}
function qa(p){
 const list=p.pairs.map((x,i)=>({...x,i})).filter(x=>viewMode==='all'||viewMode==='scripts'||(viewMode==='uncertain'?x.uncertain:x.score!=null&&x.score<70));
 return `<div class="stack"><div class="spread"><div class="buttons">${[['all','全部 '+p.pairs.length],['low','低于 70 分'],['uncertain','待核实'],['scripts','只看口播稿']].map(([k,t])=>b('mode',t,'sm '+(viewMode===k?'active':'outline'),'',k)).join('')}</div>${b('toggleAll','展开全部','link sm')}</div>
 ${list.map(x=>`<details class="card question" id="q${x.i}" ${viewMode==='scripts'||x===list[0]?'open':''}>
 <summary><span class="qnum">${String(x.i+1).padStart(2,'0')}</span><span>${esc(x.question)}</span><span class="tag ${x.score==null||x.score<70?'orange':'green'}">${x.score==null?'待核实':x.score+' 分'}</span>${icon('down')}</summary>
 <div class="qbody">
 ${viewMode==='scripts'?'':`<div class="note"><div class="spread"><h4>我的回答 · 摘要</h4><div class="buttons">${sound(x.qid,'听题')+sound(x.aid,'听回答')}</div></div><p>${esc(x.answer)}</p>
 <details class="mt"><summary>核对问答原文</summary>${[...new Set([...x.qid,...x.aid])].sort((a,b)=>a-b).map(n=>`<p class="mb">${sound([n],'')} <b>${esc(current.segments[n-1]?.speaker)}　</b>${esc(current.segments[n-1]?.text)}</p>`).join('')||'请到录音与转写中确认原文。'}</details></div>
 ${x.uncertain?`<p class="note gold">待核实　${esc(x.reason||'文字不完整，本题未计分。')}</p>`:`<div class="row">${keys.map((k,i)=>`<span class="tag">${names[i]}　${x[k]}/5</span>`).join('')}</div>`}
 <div class="dual"><div><h4 class="green">答得好</h4><p>${esc(x.good)}</p></div><div><h4 class="orange">可以改进</h4><p>${esc(x.weak)}</p></div></div>
 <div><h4>建议回答</h4><p class="pre">${esc(x.advice)}</p></div>`}
 <div class="script"><div class="spread"><h3>${icon('chat')}　下次可以这样说</h3>${b('copy','复制口播稿','outline sm','copy',x.i)}</div><p class="pre">${esc(x.script)}</p>${x.script.includes('【')?'<div class="note gold mt">请把【】中的提示换成自己的真实细节后再练习。</div>':''}</div></div></details>`).join('')||'<div class="card empty">这个筛选条件下没有题目。</div>'}
 <small>口播稿供练习。请核对专业结论，并确认所有经历都符合实际。</small></div>`
}
function pasteBox(){
 modal('粘贴或手写转写',`<form id="pasteForm" class="stack"><p class="sub">每次换人时另起一行。用“面试官”或“我”开头，后面加冒号。没有标记的内容会留给 Codex 判断。</p>
 <textarea rows="10" maxlength="200000" id="paste" aria-label="粘贴转写" placeholder="面试官：请介绍一下你最近的项目。&#10;我：我最近参与了……"></textarea>${draft.length?'<small>新内容会追加到现有转写末尾，确认保存后生效。</small>':''}</form>`,b('close','取消')+b('pasted',draft.length?'追加到转写':'导入文字','main'));
 $('#paste').focus()
}
function parsed(text){
 let a=[];
 for(let line of text.split(/\r?\n/)){
 line=line.trim();if(!line)continue;
 let m=line.match(/^(面试官|招聘方|面试者|应聘者|求职者|候选人|本人|我|问|答|[A-D]|Interviewer|Candidate|HR|Q)\s*[：:]\s*/i);
 let speaker=!m?'待辨认':/^(面试官|招聘方|问|Interviewer|HR|Q)$/i.test(m[1])?'面试官':/^[A-D]$/i.test(m[1])?m[1].toUpperCase():'我';
 let part=line.slice(m?.[0].length||0);
 while(part.length){a.push({text:part.slice(0,1200),start:null,end:null,speaker});part=part.slice(1200)}
 }
 return a
}
function speakerSelect(n=2){
 return `<select aria-label="录音中的人数" id="speakerCount">${[2,3,4,1].map(v=>`<option value="${v}" ${v===n?'selected':''}>${v===1?'不区分说话人':v+' 人对话'}</option>`).join('')}</select>`
}
function rowsHtml(){
 const places=draft.map((s,i)=>({...s,i})).filter(s=>!queryTerm||s.text.toLowerCase().includes(queryTerm)||s.speaker.toLowerCase().includes(queryTerm));
 const pages=Math.max(1,Math.ceil(places.length/40));page=Math.min(page,pages-1);
 const pagebar=pages>1?`<div class="spread mb">${b('prev','上一页','outline sm')}<span class="tiny">${page+1} / ${pages} 页</span>${b('next','下一页','outline sm')}</div>`:'';
 const labels=[...new Set(['面试官','我','待辨认',...draft.map(x=>x.speaker)])];
 return pagebar+`<div class="seglist">${places.slice(page*40,page*40+40).map(s=>`<div class="segment" id="s${s.i}"><div class="who">
 ${current.playable&&s.start!=null?b('listen',stamp(s.start),'time','play',s.start+','+s.end):`<span class="time">第 ${s.i+1} 段</span>`}
 ${isDemo()?`<div class="tiny">${esc(s.speaker)}</div>`:`<select aria-label="第 ${s.i+1} 段说话人" data-speaker="${s.i}">${opts(labels,s.speaker)}</select>`}</div>
 <div>${isDemo()?`<p>${esc(s.text)}</p>`:`<textarea aria-label="第 ${s.i+1} 段转写" data-index="${s.i}" maxlength="5000" rows="2">${esc(s.text)}</textarea><div class="buttons">${b('cut','从光标处分段','link sm','',s.i)}${s.i<draft.length-1?b('merge','合并下一段','link sm','',s.i):''}</div>`}</div></div>`).join('')||'<div class="empty">没有找到相符的转写。</div>'}</div>`
}
function transcript(){
 const r=current;
 if(tasks[r.id])return `<section class="card"><h3>${esc(r.filename||'面试转写')}</h3><p class="sub mt">处理期间暂停编辑。完成后自动显示结果。</p></section>`;
 let html='';
 if(!draft.length&&!r.filename){
 return `<section class="card stack"><div class="spread"><h2>添加面试录音</h2>${speakerSelect()}</div>
 <div class="drop" id="drop"><span class="tile">${icon('upload')}</span><h3>选择录音，或拖到这里</h3><p class="sub">支持 MP3、M4A、WAV、AAC、MP4 等 · 最长 4 小时 · 最大 2 GB</p>
 <input type="file" hidden id="file" accept="audio/*,.m4a,.mp3,.wav,.aac,.mp4,.ogg,.webm,.flac,.amr,.wma,.mkv">
 ${b('pick','选择录音并本地转写','main','wave')}<small>请只导入你有权处理的录音。音频保存在本机，不会上传到 Codex。</small></div>
 <div class="spread note"><span>已有会议纪要或文字转写？</span>${b('paste','直接粘贴问答','outline sm','doc')}</div></section>`
 }
 if(r.filename&&!isDemo())html+=`<details class="card mb" ${!draft.length?'open':''}><summary>${esc(r.filename)}　·　录音管理</summary><div class="row">${speakerSelect(r.speakers)}${b('retry','重新转写','outline sm') }${b('clearAudio','移除录音','danger sm')}</div><p class="tiny mt">重转成功会替换原转写和报告。若声音相近，可以选择不区分说话人。</p></details>`;
 if(!draft.length)return html+`<div class="note">暂时没有转写。${b('paste','手动粘贴','link')}</div>`;
 const groups=[...new Set(draft.filter(x=>/^[A-D]\d*$/.test(x.speaker)).map(x=>x.speaker))];
 return html+`<section class="card">
 <div class="spread"><h2>问答转写 <small>${draft.length} 段</small></h2><div class="buttons">${isDemo()?'':b('saveText','保存校对','outline sm','ok')+b('analyze',r.report?'重新分析':'交给 Codex 复盘','main sm','doc')}</div></div>
 ${isDemo()?'':`<div class="note mt">可以逐段修正说话人和原话。删空文字后保存可移除该段。${groups.length?'字母为声音分组。长录音每约 6 分钟重新分组，A1 和 A2 可能是不同人。':''}“待辨认”会按对话内容推断。
 <div class="buttons mt">${groups.length?b('assign','批量指定角色','outline sm'):''}${b('paste','追加文字','outline sm')}<small id="dirty">${dirty?'改动尚未保存':'转写已保存'}</small></div></div>`}
 <div class="mt mb"><input type="search" id="segSearch" aria-label="搜索转写" placeholder="搜索转写内容或说话人" value="${esc(queryTerm)}"></div>
 <div id="rows">${rowsHtml()}</div>
 </section>`
}
function bindDrop(){
 const zone=$('#drop');if(!zone)return;
 zone.ondragover=e=>{e.preventDefault();zone.classList.add('over')};zone.ondragleave=()=>zone.classList.remove('over');
 zone.ondrop=e=>{e.preventDefault();if(e.dataTransfer.files[0])upload(e.dataTransfer.files[0])};
 $('#file').onchange=e=>{if(e.target.files[0])upload(e.target.files[0])}
}
function upload(f){
 if(sending||!current)return;
 if(!f.size||f.size>2*1024**3)return toast('请选择不超过 2 GB 的有效文件。');
 const id=current.id,n=$('#speakerCount').value;
 const request=new XMLHttpRequest();sending=true;
 $('#drop').innerHTML=`<h3>导入到本机</h3><p>${esc(f.name)}</p><progress id="up" max="100"></progress>`;
 request.open('POST','/upload?'+new URLSearchParams({...ref(),name:f.name,speakers:n}));
 request.setRequestHeader('X-Interview',token);
 request.upload.onprogress=e=>{if($('#up')&&e.lengthComputable)$('#up').value=e.loaded/e.total*100};
 request.onloadend=async()=>{sending=false;try{
 if(request.status!==200){drawBody();return msg(request.responseText?JSON.parse(request.responseText).error:'文件导入失败，请检查本地服务。')}
 await fresh(id,'text')
 }catch(e){msg(e.message)}};
 request.send(f)
}

function setDirty(){dirty=true;if($('#dirty'))$('#dirty').textContent='改动尚未保存'}
async function saveText(){
 if(!dirty)return;
 const r=await api('segments',{...ref(),segments:draft});
 current={...r,playable:current.playable};dirty=false;draft=structuredClone(r.segments);
 await refresh();draw()
}
function askAnalyze(){
 if(tasks[current.id])return;
 if(!draft.some(x=>x.text.trim()))return msg('请先补充一段有效的问答。');
 const warn='将通过本机已登录的 ChatGPT 账号调用 Codex，消耗相应额度。只发送岗位名称、面试轮次和转写文字（含说话人标记）。原始音频、时间、公司、薪资和备注字段留在本机。转写中若有姓名、电话或保密内容，请先删改。';
 let check=dirty?'校对将同时保存。若内容发生变化，旧报告失效。':current.report?'成功后会替换本轮已有报告。':'';
 confirmBox('确认交给 Codex 复盘？',warn+'\n\n'+check+'请确认你有权处理这些内容。','确认分析',async()=>{
 await saveText();await api('analyze',ref());await fresh(current.id,'text')
 })
}
function assign(){
 const names=[...new Set(draft.map(x=>x.speaker))].filter(x=>/^[A-D]\d*$/.test(x));
 modal('批量指定说话人',`<p class="sub mb">先回听每组的一段原声，再选择角色。未选择的保留原标记。</p><div class="stack">${names.map(k=>{
 const i=draft.findIndex(x=>x.speaker===k);
 return `<div class="note"><div class="spread"><b>说话人 ${esc(k)}</b>${sound([i+1],'回听')}<select aria-label="指定 ${esc(k)} 的角色" data-assign="${esc(k)}">${opts(['保留原标记','面试官','我','待辨认'],'保留原标记')}</select></div><p class="tiny mt">${esc(draft[i].text.slice(0,90))}</p></div>`}).join('')}</div>`,b('close','取消')+b('assigned','应用到转写','main'))
}
function exportReport(){
 const r=current,p=r.report;
 const data=[r.company+'　'+r.role+'　'+r.round,dateText(r.time)+'　'+r.salary+'　'+r.result,'综合评分　'+(p.score==null?'待核实':p.score+' / 100')+'　'+p.scored+' 道题计分',p.dims.map((d,i)=>names[i]+' '+d).join('　'),'','面试总结',p.summary,'','亮点',...p.strengths,'','需要提升',...p.improvements,'','下轮练习',...p.practice];
 for(const [i,x] of p.pairs.entries()){
 let ids=[...new Set([...x.qid,...x.aid])].sort((a,b)=>a-b);
 data.push('','————————————','第 '+(i+1)+' 题　'+x.question+'　'+(x.uncertain?'待核实':x.score+' 分'),...ids.map(n=>{
 let s=r.segments[n-1];return [stamp(s.start),s.speaker,s.text].filter(Boolean).join('　')
 }),x.uncertain?x.reason:keys.map((k,i)=>names[i]+' '+x[k]+'/5').join('　'),'','实际回答摘要',x.answer,'答得好的地方',x.good,'可以改进',x.weak,'建议回答',x.advice,'下次口播稿',x.script)
 }
 data.push('','每题四项各 5 分，合计乘 5。总分为可评分题目的平均值，仅供练习。');
 let a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff',data.join('\r\n')],{type:'text/plain;charset=utf-8'}));a.download=(r.time.slice(0,10)+'_'+r.company+'_'+r.role+'_'+r.round+'_复盘.txt').replace(/[\\/:*?"<>|]/g,'_');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
async function systemInfo(){
 const a=health.codex,s=a==='ok'?'已用 ChatGPT 账号登录':a==='key'?'请切换到 ChatGPT 登录，工具不使用 API 密钥':a==='missing'?'未找到 Codex 桌面应用':a?'请在 Codex 内登录 ChatGPT 后重新检测':'正在检测…';
 modal('本地服务',`<div class="stack">
 <p class="note">录音、转写和报告保存在程序旁的 data 文件夹中，未加密。换电脑时请退出服务后复制整个 InterviewDesk 文件夹。不要将带有个人记录的目录分享给别人。</p>
 <div><h3>本地转写</h3><p>${health.speech===undefined?'正在检测…':health.speech?'语音模型已就绪':'缺少模型文件，请检查 models 文件夹。'}</p></div>
 <div><h3>Codex 分析</h3><p>${s}</p></div>
 <small>分析时需要联网，按当前账号的 Codex 额度使用。录音、公司、薪资、备注字段不会发给 Codex，但转写正文里可能包含这些内容，请在提交前校对。</small>
 <small>关闭浏览器标签页后，本地服务仍在电脑上运行。需要完全退出时点下方按钮，以后可双击启动文件再打开。</small></div>`,b('exit','退出本地服务','danger sm')+b('check','重新检测','outline sm'))
}
async function checkSystem(){
 health=await api('health');$('#system i').classList.toggle('off',health.codex!=='ok'||!health.speech);
 if(dialog.open&&$('#dialogTitle').textContent==='本地服务')systemInfo()
}
async function copyText(txt){
 try{await navigator.clipboard.writeText(txt);toast('口播稿已复制')}catch{
 modal('手动复制口播稿',`<textarea id="manualCopy" aria-label="口播稿" readonly rows="10">${esc(txt)}</textarea>`);$('#manualCopy').select()
 }
}
document.addEventListener('click',async e=>{
 const el=e.target.closest('button[data-do]');if(!el||el.disabled)return;
 const a=el.dataset.do,v=el.dataset.v,r=current;
 try{
 switch(a){
 case 'close':return closeBox();
 case 'confirm':{const cb=afterConfirm;afterConfirm=null;dialog.close();if(cb)await cb();break}
 case 'clear':return clearFilter();
 case 'open':case 'sample':case 'home':
 if(guard())await choose(a==='home'?null:a==='sample'?'demo':v);break;
 case 'add':if(dirty)return toast("请先保存转写校对，再新建面试。");recordForm(false);break;
 case 'edit':if(dirty)return toast("请先保存转写校对，再编辑面试信息。");recordForm(true);break;
 case 'delete':confirmBox('删除这场面试？','会删除“'+r.company+' · '+r.role+' · '+r.round+'”的录音、转写和报告。无法撤销。','确认删除',async()=>{
 if($('#player')){$('#player').pause();$('#player').removeAttribute('src');$('#player').load()}
 await api('delete',ref());await fresh(null);toast('面试已删除')
 },true);break;
 case 'system':systemInfo();break;
 case 'check':await checkSystem();break;
 case 'exit':if(guard()){await api('exit');stopped=true;dialog.close();document.body.innerHTML='<div class="wrap card mt"><h2>本地服务已退出</h2><p>现在可以关闭此页面。下次双击启动文件即可继续。</p></div>'}break;
 case 'tab':tab=v;drawBody();break;
 case 'pick':$('#file').click();break;
 case 'paste':pasteBox();break;
 case 'pasted':{
 const add=parsed($('#paste').value);if(!add.length)throw Error('请先填写问答。');
 formChanged=false;dialog.close();draft.push(...add);setDirty();queryTerm='';page=Math.floor((draft.length-1)/40);drawBody();
 if(!r.report){await saveText();toast('文字已保存，请核对后分析。')}else toast('已追加，请保存校对。');break}
 case 'assign':assign();break;
 case 'assigned':{
 let tags=Object.fromEntries(all('[data-assign]').map(x=>[x.dataset.assign,x.value]).filter(x=>x[1]!=='保留原标记'));
 draft.forEach(x=>{if(tags[x.speaker])x.speaker=tags[x.speaker]});dialog.close();if(Object.keys(tags).length)setDirty();drawBody();break}
 case 'merge':case 'cut':{
 const n=+v,s=draft[n];let area=$('.seglist'),pos=area.scrollTop;
 if(a==='cut'){
 const idx=$('[data-index="'+n+'"]').selectionStart;
 if(idx===0||idx>=s.text.length)return msg('请先把光标放在这段文字中间的分界处。');
 const next={...s,text:s.text.slice(idx),speaker:'待辨认'};
 if(s.start!=null){s.end=next.start=Number((s.start+(s.end-s.start)*idx/s.text.length).toFixed(2))}
 s.text=s.text.slice(0,idx);draft.splice(n+1,0,next);
 }else{
 const next=draft[n+1];if(!next)return;
 if(queryTerm)return msg('请先清除搜索条件，避免合并隐藏的段落。');
 if((s.text+next.text).length>4999)return msg('合并后文字过长。');
 s.text=s.text+' '+next.text;if(s.start!=null&&next.end!=null)s.end=next.end;draft.splice(n+1,1)
 }
 setDirty();drawBody();$('.seglist').scrollTop=pos;break}
 case 'prev':case 'next':page=Math.max(0,page+(a==='prev'?-1:1));$('#rows').innerHTML=rowsHtml();break;
 case 'saveText':
 if(!dirty)return toast('当前转写已保存。');
 if(r.report)confirmBox('保存新转写？','内容变化后旧报告会失效。建议先导出旧报告，再重新分析。','保存校对',saveText);else{await saveText();toast('校对已保存')}break;
 case 'analyze':askAnalyze();break;
 case 'retry':{
 if(dirty)return toast('请先保存校对。');
 const n=Number($('#speakerCount').value);
 confirmBox('从原录音重新转写？','成功后会替换当前的校对文字和报告。失败时保留之前保存的内容。','重新转写',async()=>{await api('retry',{...ref(),speakers:n});await fresh(r.id,'text')});break}
 case 'clearAudio':if(dirty)return toast('请先保存校对。');confirmBox('移除本机录音？','原录音及回听副本会被删除。已保存的文字和报告仍会保留，无法再定位回听。','移除录音',async()=>{
 if($('#player')){$('#player').removeAttribute('src');$('#player').load()}
 await api('forget',ref());await fresh(r.id,'text')
 },true);break;
 case 'cancel':await api('cancel',ref());toast('正在停止处理。');break;
 case 'listen':{
 const player=$('#player');if(!player)return;
 const [start,end]=v.split(',').map(Number);stopAt=null;player.currentTime=Math.max(0,start-.13);await player.play();stopAt=end+.15;break}
 case 'speed':{
 let audio=$('#player'),speeds=[1,1.25,1.5,1.75,2,.75];audio.playbackRate=speeds[(speeds.indexOf(audio.playbackRate)+1)%speeds.length];el.textContent=audio.playbackRate+'×';break}
 case 'mode':viewMode=v;drawBody();break;
 case 'toggleAll':{
 const open=!!$('.question:not([open])');all('.question').forEach(x=>x.open=open);el.textContent=open?'收起全部':'展开全部';break}
 case 'focus':case 'uncertain':tab='qa';viewMode=a==='focus'?'all':'uncertain';drawBody();
 if(a==='focus'){const target=$('#q'+v);target.open=true;target.querySelector('.script').scrollIntoView({block:'center'})}
 else $('#body').scrollIntoView({block:'start'});break;
 case 'copy':await copyText(r.report.pairs[Number(v)].script);break;
 case 'export':exportReport();break
 }
 }catch(error){msg(error.message)}
});
document.addEventListener('input',e=>{
 const t=e.target;
 if(t.id==='search')library();
 if(t.id==='segSearch'){queryTerm=t.value.toLowerCase().trim();page=0;$('#rows').innerHTML=rowsHtml()}
 if(t.matches('[data-index]')){draft[+t.dataset.index].text=t.value;setDirty()}
});
document.addEventListener('change',e=>{
 const t=e.target;
 if(t.id==='round'||t.id==='result')library();
 if(t.matches('[data-speaker]')){draft[+t.dataset.speaker].speaker=t.value;setDirty()}
});
window.onbeforeunload=e=>{if(dirty||sending||formChanged){e.preventDefault();e.returnValue=''}};
let polling=false;
async function poll(){
 if(polling||stopped)return;
 polling=true;
 try{
 const id=current?.id,was=tasks[id],seq=requestSeq;
 const data=await api('list');
 if(stopped||seq!==requestSeq)return;
 const changed=JSON.stringify([items,tasks])!==JSON.stringify([data.items,data.tasks]);
 items=data.items;tasks=data.tasks;
 if(changed)library();
 $('#notice').hidden=true;
 if(!id||isDemo()||id!==current?.id||sending||seq!==requestSeq)return;
 if(tasks[id]){
 const info=tasks[id];
 if(!$('#progress')){if(!dirty)draw()}
 else{if(info.kind==='audio')$('#progress').value=info.percent;$('#pct').textContent=info.kind==='audio'?info.percent+'%':'已用时 '+stamp(Math.max(0,Date.now()/1000-info.started));$('#progressMsg').textContent=info.message}
 }else{
 const newItem=items.find(x=>x.id===id);
 if(!newItem&&!dirty&&!dialog.open)await choose(null,'',false);
 else if(newItem?.revision!==current.revision&&!dirty&&!dialog.open){
 await choose(id,was?.kind==='analyze'&&newItem?.hasReport?'overview':was?'text':'',false);
 if(was)toast(current.error?'处理已结束，请查看提示。':was.kind==='audio'?'转写完成，请先核对。':'报告已生成。')
 }
 }
 }catch(e){if(!stopped){$('#notice').textContent=e.message;$('#notice').hidden=false}}
 finally{polling=false}
}
async function start(){
 $('#round').innerHTML='<option value="">全部轮次</option>'+opts(rounds);
 $('#result').innerHTML='<option value="">全部结果</option>'+opts(results);
 await refresh();let last='';try{last=localStorage.getItem('interview.current')}catch{}
 await choose(items.find(i=>i.id===last)?.id||items[0]?.id||null,'',false);
 checkSystem().catch(()=>{});setInterval(poll,2200)
}
start().catch(e=>{main.textContent=e.message})
