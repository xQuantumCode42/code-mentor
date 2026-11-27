import { randomBytes } from 'node:crypto';

export function webviewHtml(cspSource:string):string {
  const nonce = randomBytes(18).toString('base64');
  return '<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'nonce-'+nonce+'\'; script-src \'nonce-'+nonce+'\';">'+
    '<title>CodeMentor</title><style nonce="'+nonce+'">'+css+'</style></head><body>'+body+
    '<script nonce="'+nonce+'">'+script+'</script></body></html>';
}
const body = `
<header><div><span class="eyebrow">CODEMENTOR · 開發預覽 0.1</span><h1>把理解，寫進程式。</h1><p>從想法開始，依你的步調增加協助。</p></div><button id="newTask" class="quiet">新任務</button></header>
<nav aria-label="教學模式">
<button data-mode="concept" aria-pressed="true"><small>01</small><strong>構想</strong><span>原理與下一步</span></button>
<button data-mode="scaffold" aria-pressed="false"><small>02</small><strong>框架</strong><span>骨架與核心 TODO</span></button>
<button data-mode="solution" aria-pressed="false"><small>03</small><strong>解答</strong><span>參考實作與取捨</span></button>
</nav>
<main>
<section class="context"><div class="section-top"><h2>目前的學習素材</h2><button id="capture" class="quiet">加入目前選取</button></div><p id="source">尚未加入來源。也可以先從問題開始。</p><p id="freshness" class="muted">僅處理選取內容；尚無 Repository 語意分析。</p><div class="context-tools"><label><input id="auto" type="checkbox" checked>定時本機檢查</label><span id="interval"></span><button id="refresh" class="quiet">檢查一次</button><button id="removeSource" class="quiet">移除素材</button></div></section>
<section class="learning"><div class="section-top"><h2 id="goal">今天想理解什麼？</h2><span id="status" role="status">準備開始</span></div><p id="modeHint">你來實作核心，我們先討論想法。</p><div id="error" role="alert" hidden></div><div id="conversation" aria-label="任務討論"></div><div id="working" hidden>正在生成並檢查回答，完成後顯示…</div><form id="form"><label for="question">你的問題或目前卡點</label><textarea id="question" maxlength="8000" rows="4" placeholder="例如：重試應該在哪些條件下停止？"></textarea><div class="compose-footer"><span>切換模式保留同一任務；不會寫入專案。</span><div><button id="cancel" type="button" class="quiet" disabled>取消</button><button id="send" type="submit" class="primary">送出問題 ↗</button></div></div></form></section>
<details><summary>連線與本機資料</summary><p>Provider：OpenAI／Codex App Server，官方 ChatGPT 登入。會傳送問題、有限歷史與所選素材，可能消耗訂閱額度。本機檢查不呼叫模型。</p><p>此開發預覽的工具權限尚待對抗性實測；真實連線需在 VS Code 確認。回答先緩衝檢查，不即時顯示逐字串流。</p><div class="settings-row"><span id="account">尚未連線</span><button id="login" class="quiet">登入／檢查狀態</button><button id="history" class="quiet">啟用本機歷程</button><button id="clear" class="quiet">清除本機歷程</button></div><p id="storage" class="muted">歷程儲存尚未啟用。資料庫未加密；原始選取 buffer 不寫入。</p></details>
</main><footer>先理解，再實作。 · 本版不提供自動套用</footer>
`;
const css = `
:root{color-scheme:light dark;--accent:#c88e5e;--border:var(--vscode-panel-border,#454545)}*{box-sizing:border-box}body{font-family:var(--vscode-font-family,system-ui);color:var(--vscode-foreground);background:var(--vscode-editor-background);margin:0;padding:30px;max-width:1100px;margin-inline:auto;font-size:14px;line-height:1.6}button,textarea{font:inherit}button{cursor:pointer;border:1px solid var(--border);color:inherit;background:transparent;border-radius:7px;padding:7px 12px}button:hover{background:var(--vscode-list-hoverBackground)}button:focus-visible,textarea:focus-visible,summary:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:3px}button:disabled{opacity:.45;cursor:default}.quiet{font-size:12px}.primary{background:var(--accent);color:#1e1712;border-color:transparent;font-weight:650}header,.section-top,.compose-footer,.settings-row{display:flex;align-items:center;justify-content:space-between;gap:14px}header{margin-bottom:30px}h1{font-size:29px;font-weight:600;letter-spacing:.02em;margin:8px 0}header p{margin:0;opacity:.65}.eyebrow{font-size:10px;letter-spacing:.17em;color:var(--accent)}nav{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:25px}nav button{text-align:left;padding:16px;display:grid;grid-template-columns:28px 1fr;align-items:center}nav small{opacity:.5;grid-row:span 2}nav strong{font-size:16px;font-weight:600}nav span{font-size:11px;opacity:.6}nav button[aria-pressed=true]{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,transparent)}h2{font-size:14px;font-weight:650;margin:0}.context{border:1px solid var(--border);border-radius:9px;padding:18px 20px}.context p{font-size:12px;margin:8px 0;overflow-wrap:anywhere}.muted{opacity:.6}.context-tools{display:flex;gap:13px;align-items:center;flex-wrap:wrap;font-size:11px}.context-tools button{padding:3px 7px}.learning{margin:27px 0}.learning>.section-top h2{font-size:19px;max-width:75%;overflow-wrap:anywhere}#status{font-size:11px;color:var(--accent)}#modeHint{font-size:12px;opacity:.65}#conversation{display:flex;flex-direction:column;gap:14px;margin:24px 0}.message{border-left:2px solid var(--border);padding:4px 16px;white-space:pre-wrap;overflow-wrap:anywhere}.message.assistant{border-color:var(--accent)}.message-label{display:block;font-size:10px;letter-spacing:.06em;opacity:.55;margin-bottom:6px}.message p{margin:0;font-family:var(--vscode-editor-font-family,monospace);font-size:13px}.message details{white-space:normal}.message summary{cursor:pointer;font-size:12px}.message summary+p{white-space:pre-wrap;margin-top:8px}#error{padding:12px;border:1px solid var(--vscode-inputValidation-warningBorder,#b98d48);border-radius:6px;font-size:12px}#working{opacity:.65;padding:20px 0;font-size:12px}form{margin-top:22px}form label{display:block;font-size:12px;margin-bottom:8px}textarea{display:block;resize:vertical;min-height:95px;width:100%;background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--border);border-radius:7px;padding:12px}.compose-footer{margin-top:10px}.compose-footer>span{font-size:10px;opacity:.6}.compose-footer>div{display:flex;gap:8px}main>details{border-top:1px solid var(--border);padding-top:16px;font-size:12px}main>details>p{opacity:.7;max-width:800px}summary{cursor:pointer}.settings-row{justify-content:flex-start;flex-wrap:wrap}footer{margin-top:28px;font-size:10px;opacity:.4}#interval{opacity:.6}@media(max-width:600px){body{padding:18px}h1{font-size:23px}nav{gap:6px}nav button{padding:11px 9px;grid-template-columns:1fr}nav small{display:none}nav span{font-size:10px}.compose-footer{align-items:flex-end}.compose-footer>span{max-width:45%}}
`;
const script = `
const api=acquireVsCodeApi();
const $=id=>document.getElementById(id);
let state;
const modeNames={concept:'構想',scaffold:'框架',solution:'解答'};
const statuses={idle:'準備開始',generating:'生成中',complete:'回答完成',cancelled:'已取消',blocked:'內容已攔截',error:'需要重試',interrupted:'上次生成中斷'};
function post(type,data={}){api.postMessage({type,...data});}
for(const button of document.querySelectorAll('[data-mode]'))button.onclick=()=>post('mode',{mode:button.dataset.mode});
for(const id of ['capture','refresh','removeSource','cancel','newTask','login','history','clear'])$(id).onclick=()=>post(id);
$('auto').onchange=()=>post('auto',{enabled:$('auto').checked});
$('form').onsubmit=e=>{e.preventDefault();const text=$('question').value.trim();if(text){post('send',{text});}};
window.addEventListener('message',({data})=>{
 if(data.type!=='state')return;
 state=data; const task=data.task;
 for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===task.mode));
 $('goal').textContent=task.goal||'今天想理解什麼？';
 $('status').textContent=statuses[task.status]||task.status;
 $('modeHint').textContent={concept:'你來實作核心，我們先討論想法。',scaffold:'減少樣板工作，核心練習保留 TODO。',solution:'閱讀完整參考與取捨，再對照自己的實作。'}[task.mode];
 const busy=task.status==='generating';$('send').disabled=busy;$('cancel').disabled=!busy;$('working').hidden=!busy;
 $('error').textContent=data.error||task.error||'';$('error').hidden=!$('error').textContent;
 $('source').textContent=data.source?data.source.path+' · buffer v'+data.source.version+' · 第 '+data.source.startLine+'–'+data.source.endLine+' 行':'尚未加入來源。也可以先從問題開始。';
 $('freshness').textContent=data.snapshot?'本機索引 '+data.snapshot.id.slice(0,8)+' · '+new Date(data.snapshot.createdAt).toLocaleTimeString()+' · '+(data.stale?'已過期，送出前會重新擷取':'目前來源版本')+'；非語意分析':'尚無 Snapshot；僅處理選取內容。';
 $('auto').checked=data.auto;$('interval').textContent=data.interval+' 秒／次';
 $('account').textContent=data.account;$('history').disabled=data.history;$('storage').textContent=data.history?'本機歷程已啟用，可能包含對話中的程式碼；資料庫未加密。':'歷程儲存尚未啟用。資料庫未加密；原始選取 buffer 不寫入。';
 const container=$('conversation');container.replaceChildren();
 for(const m of task.messages){
  const row=document.createElement('article');row.className='message '+m.role;
  const label=document.createElement('span');label.className='message-label';label.textContent=(m.role==='user'?'你':'TUTOR')+' · '+modeNames[m.mode]+(m.source?' · '+m.source.path+' v'+m.source.version+'（歷史來源）':'');row.append(label);
  const p=document.createElement('p');p.textContent=m.text;
  if(m.role==='assistant'&&m.mode!==task.mode){const d=document.createElement('details');const s=document.createElement('summary');s.textContent='查看先前'+modeNames[m.mode]+'回答（已揭露歷史）';d.append(s,p);row.append(d);}else row.append(p);
  container.append(row);
 }
 if(data.sent)$('question').value='';
});
post('ready');
`;
