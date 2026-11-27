const {spawn}=require('node:child_process');const path=require('node:path');const fs=require('node:fs');
const root=process.cwd();const workspace=path.join(root,'.spike/smoke-workspace');
fs.mkdirSync(workspace,{recursive:true});fs.writeFileSync(path.join(workspace,'retry.ts'),'export const retryLimit = 3;\n');
fs.rmSync(path.join(root,'.spike/host-result.json'),{force:true});
const executable=process.env.CODEMENTOR_VSCODE_PATH || (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA,'Programs/Microsoft VS Code/Code.exe') : undefined);
if(!executable || !fs.existsSync(executable)){console.error('Set CODEMENTOR_VSCODE_PATH to the VS Code executable.');process.exit(1);}
const env={...process.env,CODEMENTOR_SMOKE_RESULT:path.join(root,'.spike/host-result.json')};
delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(executable,[
 '--new-window','--disable-extensions','--disable-workspace-trust','--skip-welcome','--skip-release-notes','--disable-gpu',
 '--user-data-dir='+path.join(root,'.spike/vscode-user'),
 '--extensions-dir='+path.join(root,'.spike/vscode-extensions'),
 '--extensionDevelopmentPath='+path.join(root,'apps/vscode-extension'),
 '--extensionTestsPath='+path.join(root,'dist/scripts/host-smoke.js'),
 workspace
],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
const log=fs.createWriteStream(path.join(root,'.spike/host-launch.log'));
child.stdout.pipe(log);child.stderr.pipe(log);
child.on('error',()=>{console.error('Cannot launch isolated VS Code test host');process.exitCode=1;});
const timer=setTimeout(()=>{child.kill();console.error('Extension Host timeout');},60000);
child.on('exit',code=>{clearTimeout(timer);console.log('Isolated VS Code host exit:',code);process.exitCode=code||0;});
