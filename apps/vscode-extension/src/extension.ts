import * as vscode from 'vscode';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import type { Source } from '../../../packages/core/src/contracts';
import { isMode } from '../../../packages/core/src/contracts';
import { Tutor } from '../../../packages/tutor/src/tutor';
import { CodexAdapter, supportedVersion } from '../../../packages/ai-adapters/src/codex';
import { captureSource } from '../../../packages/context-engine/src/privacy';
import { ContextEngine } from '../../../packages/context-engine/src/context';
import { TaskStore } from '../../../packages/storage/src/store';
import { webviewHtml } from './webview';

let desk:Desk|undefined;
export function activate(context:vscode.ExtensionContext) {
  async function open(selection:boolean) {
    if (!vscode.workspace.isTrusted || vscode.env.remoteName || vscode.env.uiKind !== vscode.UIKind.Desktop) {
      void vscode.window.showWarningMessage('CodeMentor 預覽版需要受信任的本機 Desktop Workspace。'); return;
    }
    const folders = vscode.workspace.workspaceFolders?.filter(f => f.uri.scheme === 'file') ?? [];
    if (!folders.length) { void vscode.window.showInformationMessage('請先開啟本機專案資料夾。'); return; }
    const editorFolder = vscode.window.activeTextEditor ? vscode.workspace.getWorkspaceFolder(vscode.window.activeTextEditor.document.uri) : undefined;
    const folder = editorFolder ?? folders[0]!;
    if (desk && desk.folder.uri.toString() !== folder.uri.toString()) { await desk.dispose(); desk = undefined; }
    if (!desk) { desk = new Desk(context,folder); await desk.initialize(); }
    if (selection) await desk.capture();
    desk.panel.reveal(vscode.ViewColumn.Beside,true);
  }
  context.subscriptions.push(
    vscode.commands.registerCommand('codementor.open',() => open(false)),
    vscode.commands.registerCommand('codementor.selection',() => open(true)),
    {dispose:() => {void desk?.dispose();desk=undefined;}},
  );
}
export async function deactivate() { await desk?.dispose(); desk = undefined; }

class Desk {
  readonly panel:vscode.WebviewPanel;
  private adapter:CodexAdapter;
  private tutor:Tutor;
  private engine = new ContextEngine();
  private source?:Source;
  private sourceUri?:vscode.Uri;
  private selection?:vscode.Range;
  private store?:TaskStore;
  private history = false;
  private authorized = false;
  private disposed = false;
  private account = '尚未連線';
  private error?:string;
  private auto = true;
  private interval = 60;
  private timer?:NodeJS.Timeout;
  private disposables:vscode.Disposable[] = [];
  private unsubscribe?:()=>void;
  private sending = false;
  private initialized = false;
  private closing?:Promise<void>;
  private key:string;
  constructor(private context:vscode.ExtensionContext,readonly folder:vscode.WorkspaceFolder) {
    this.key = createHash('sha256').update(folder.uri.toString()).digest('hex');
    const config = vscode.workspace.getConfiguration('codementor');
    let executable = config.get<string>('codexPath','');
    if (!executable) {
      const extension = vscode.extensions.getExtension('openai.chatgpt');
      executable = extension && process.platform === 'win32' ? path.join(extension.extensionPath,'bin','windows-x86_64','codex.exe') : 'codex';
    }
    this.adapter = new CodexAdapter({
      executable,home:path.join(context.globalStorageUri.fsPath,'provider-profile'),
      model:config.get<string>('model','') || undefined,
    });
    this.tutor = new Tutor(this.adapter);
    this.panel = vscode.window.createWebviewPanel('codementor','CodeMentor',vscode.ViewColumn.Beside,{enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[]});
    this.panel.webview.html = webviewHtml(this.panel.webview.cspSource);
    this.disposables.push(
      this.panel.webview.onDidReceiveMessage(message => {void this.handle(message).catch(() => {this.error='操作未完成，請重試或檢查設定。';this.publish();});}),
      this.panel.onDidDispose(() => {void this.dispose();if(desk===this)desk=undefined;}),
      vscode.workspace.onDidChangeTextDocument(e => {
        if(e.document.uri.toString()===this.sourceUri?.toString()) {this.engine.markDirty();this.publish();}
      }),
      vscode.workspace.onDidDeleteFiles(e => {
        if(e.files.some(uri => uri.toString()===this.sourceUri?.toString()))this.removeSource();
      }),
      vscode.workspace.onDidRenameFiles(e => {
        if(e.files.some(f => f.oldUri.toString()===this.sourceUri?.toString()))this.removeSource();
      }),
      vscode.workspace.onDidChangeConfiguration(e => {
        if(e.affectsConfiguration('codementor.excludedPaths')){void this.revokeContext().catch(()=>{this.error='排除規則已變更，但本機歷程清除失敗，請重試清除歷程。';this.publish();});}
        if(e.affectsConfiguration('codementor.localCheckIntervalSeconds'))this.resetTimer();
        if(e.affectsConfiguration('codementor.codexPath')||e.affectsConfiguration('codementor.model')) {
          this.tutor.cancel();this.authorized=false;this.error='Provider 設定已變更，請關閉工作台後重新開啟。';this.adapter.dispose();this.publish();
        }
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        if(!vscode.workspace.workspaceFolders?.some(f=>f.uri.toString()===this.folder.uri.toString()))void this.dispose();
      }),
    );
    this.resetTimer();
  }
  async initialize() {
    this.history = this.context.globalState.get<boolean>('history:'+this.key,false);
    if(this.history) await this.openStore(true);
    this.unsubscribe = this.tutor.subscribe(() => {
      this.publish();
      if(this.store) {
        try {this.store.save(this.key,this.tutor.state);void this.store.flush().catch(()=>{this.error='本機歷程儲存失敗，目前進度尚未保存。';this.publish();});}
        catch {this.error='本機歷程未保存，可能包含疑似秘密。';this.publish();}
      }
    });
    this.initialized = true; this.publish();
  }
  private async openStore(restore=false) {
    try {
      const folder = path.join(this.context.globalStorageUri.fsPath,'workspaces',this.key);
      await mkdir(folder,{recursive:true});
      const store = await TaskStore.open(path.join(folder,'learning.sqlite'),this.context.asAbsolutePath('out/sql-wasm.wasm'));
      if(this.disposed){store.close();return;}
      this.store=store;
      if(restore){const previous = store.load(this.key);if(previous)this.tutor.state=previous;}
    } catch {this.store?.close();this.store=undefined;this.error='無法開啟本機歷程（可能由另一視窗使用或殘留鎖定）；資料未覆寫，此次暫存記憶體。';this.history=false;}
  }
  private resetTimer() {
    if(this.timer)clearInterval(this.timer);
    const configured=vscode.workspace.getConfiguration('codementor').get<number>('localCheckIntervalSeconds',60);
    this.interval=Number.isFinite(configured)?Math.max(15,Math.min(3600,configured)):60;
    this.timer=setInterval(()=>{if(this.auto)void this.checkFreshness();},this.interval*1000);
  }
  private async checkFreshness() {
    if(!this.sourceUri||!this.source)return;
    try {
      const source=this.source;const uri=this.sourceUri;const range=this.selection;
      const document = await vscode.workspace.openTextDocument(uri);
      const version=document.version;
      const current=range?await captureSource({root:this.folder.uri.fsPath,file:uri.fsPath,version,startLine:range.start.line+1,endLine:range.end.line+1,excludes:vscode.workspace.getConfiguration('codementor').get<string[]>('excludedPaths',[]),read:()=>{if(document.version!==version)throw new Error('Changed');return document.getText(range);}}):undefined;
      if(this.source!==source)return;
      if(!current||current.version!==source.version||current.hash!==source.hash)this.engine.markDirty();
    } catch {this.engine.markDirty();}
    this.publish();
  }
  async capture() {
    const editor=vscode.window.activeTextEditor;
    if(!editor||editor.selection.isEmpty){this.error='請先在專案編輯器選取一段程式，再加入素材。';this.publish();return;}
    await this.captureDocument(editor.document,editor.selection);
  }
  private async captureDocument(document:vscode.TextDocument,range:vscode.Range):Promise<void> {
    if(!vscode.workspace.isTrusted||document.uri.scheme!=='file'||vscode.workspace.getWorkspaceFolder(document.uri)?.uri.toString()!==this.folder.uri.toString()) {
      this.removeSource();throw new Error('Unauthorized source');
    }
    const version=document.version;
    const exclusions=vscode.workspace.getConfiguration('codementor').get<string[]>('excludedPaths',[]);
    const source=await captureSource({
      root:this.folder.uri.fsPath,file:document.uri.fsPath,version,
      startLine:range.start.line+1,endLine:range.end.line+1,excludes:exclusions,
      read:()=>{
        if(document.version!==version||document.isClosed)throw new Error('Document changed');
        return document.getText(range);
      },
    });
    if(this.disposed)return;
    if(!source||document.version!==version) {
      this.removeSource();this.error='素材未加入：可能屬排除路徑、含疑似秘密、過長、無法確認邊界或已變更。請選取較小的安全範圍。';this.publish();return;
    }
    this.source=source;this.sourceUri=document.uri;this.selection=new vscode.Range(range.start,range.end);
    this.engine.update(source);this.error=undefined;this.publish();
  }
  private async revokeContext() {
    this.tutor.newTask();this.removeSource();
    if(this.store){this.store.clear(this.key);await this.store.flush();}
    this.error='排除規則已更新，已清除本工作台的素材與對話快取；已送出的資料無法由此收回。';this.publish();
  }
  private removeSource() {this.source=undefined;this.sourceUri=undefined;this.selection=undefined;this.engine.clear();this.publish();}
  private async permission():Promise<boolean> {
    if(this.authorized)return true;
    const answer=await vscode.window.showWarningMessage(
      '啟用實驗性 Codex 連線？問題、有限任務歷史與目前選取素材將傳給 OpenAI，用於教學並可能消耗訂閱額度。使用獨立官方登入；不寫入專案。此預覽版的工具／程序／網路限制尚未完成真實對抗性驗收。',
      {modal:true,detail:'僅支援 Codex '+supportedVersion+'。若不啟用，仍可操作本機模式與素材。已知秘密樣式會被攔截，但自動偵測無法保證辨識所有敏感資料。'},
      '啟用本次工作台',
    );
    this.authorized=answer==='啟用本次工作台'&&!this.disposed;
    return this.authorized;
  }
  private async handle(message:unknown) {
    if(this.disposed||!this.initialized||!vscode.workspace.isTrusted||typeof message!=='object'||!message)return;
    const m=message as Record<string,unknown>;
    switch(m.type) {
      case 'ready':this.publish();break;
      case 'mode':if(isMode(m.mode))this.tutor.setMode(m.mode);break;
      case 'capture':await this.capture();break;
      case 'refresh':await this.checkFreshness();break;
      case 'removeSource':this.removeSource();break;
      case 'auto':if(typeof m.enabled==='boolean'){this.auto=m.enabled;this.publish();}break;
      case 'cancel':this.tutor.cancel();break;
      case 'newTask':this.tutor.newTask();this.error=undefined;this.publish();break;
      case 'login':{
        if(!await this.permission())break;
        try {
          const account=await this.adapter.account();
          if(account==='none'){
            const url=await this.adapter.login();await vscode.env.openExternal(vscode.Uri.parse(url));
            this.account='請在官方頁面登入，再點一次檢查狀態';
          } else this.account=account==='chatgpt'?'ChatGPT 官方登入':'不支援此認證模式，請使用獨立 ChatGPT 登入';
        } catch {this.account='尚未連線';this.error='無法連線。請確認 Codex 執行檔及鎖定版本；此工作台不讀取其他產品的登入 Token。';}
        this.publish();break;
      }
      case 'send':{
        if(typeof m.text!=='string'||!m.text.trim()||m.text.length>8000||this.sending)break;
        this.sending=true;
        const taskId=this.tutor.state.id;const revision=this.tutor.state.modeRevision;
        try {
          if(!await this.permission())break;
          if(this.sourceUri&&this.selection) {
            const document=await vscode.workspace.openTextDocument(this.sourceUri);
            await this.captureDocument(document,this.selection);
            if(!this.source)throw new Error('Source invalidated');
          }
          if(this.disposed||taskId!==this.tutor.state.id||revision!==this.tutor.state.modeRevision)break;
          this.error=undefined;
          const pending=this.tutor.send(m.text,this.source,this.engine.snapshot?.id);
          this.publish(true);await pending;
        } finally {this.sending=false;this.publish();}
        break;
      }
      case 'history':{
        if(this.history)break;
        const answer=await vscode.window.showInformationMessage('啟用本機歷程？SQLite 會保存任務與對話，回答可能包含程式碼；資料庫未加密。原始選取 buffer 不會單獨持久化。',{modal:true},'啟用本機歷程');
        if(answer==='啟用本機歷程'&&!this.disposed){
          this.history=true;await this.openStore(false);
          if(this.store){this.store.save(this.key,this.tutor.state);await this.store.flush();await this.context.globalState.update('history:'+this.key,true);}
          this.publish();
        }break;
      }
      case 'clear':{
        const answer=await vscode.window.showWarningMessage('清除目前 Workspace 的任務與本機歷程？',{modal:true},'清除');
        if(answer==='清除'&&!this.disposed){
          // Remove memory first, then persist deletion; never replay source or old history.
          this.tutor.newTask();this.removeSource();
          if(this.store){this.store.clear(this.key);await this.store.flush();}
          else if(this.context.globalState.get<boolean>('history:'+this.key,false)) {
            this.error='記憶體已清除，但磁碟歷程尚未清除：資料庫由其他視窗使用或鎖定。請先關閉其他工作台；異常中止的鎖定復原方式見 README。';this.publish();break;
          }
          await this.context.globalState.update('history:'+this.key,false);
          this.store?.close();this.store=undefined;this.history=false;this.error=undefined;this.publish();
        }break;
      }
    }
  }
  private publish(sent=false) {
    if(this.disposed)return;
    const source=this.source?{path:this.source.path,kind:this.source.kind,version:this.source.version,hash:this.source.hash,startLine:this.source.startLine,endLine:this.source.endLine}:undefined;
    void this.panel.webview.postMessage({
      type:'state',task:this.tutor.state,source,
      snapshot:this.engine.snapshot?{id:this.engine.snapshot.id,createdAt:this.engine.snapshot.createdAt}:undefined,
      stale:this.engine.stale,auto:this.auto,interval:this.interval,account:this.account,error:this.error,history:this.history,sent,
    });
  }
  dispose():Promise<void> {
    if(this.closing)return this.closing;
    this.disposed=true;this.unsubscribe?.();this.tutor.dispose();
    if(this.timer)clearInterval(this.timer);
    this.disposables.forEach(d=>d.dispose());this.disposables=[];
    this.source=undefined;this.engine.clear();
    this.closing=(async()=>{if(this.store){try{await this.store.flush();}catch{}this.store.close();this.store=undefined;}this.panel.dispose();})();
    return this.closing;
  }
}
