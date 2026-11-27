import * as vscode from 'vscode';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function run():Promise<void> {
  const resultFile=process.env.CODEMENTOR_SMOKE_RESULT;
  try {
    const extension=vscode.extensions.getExtension('codementor-local.codementor');
    assert.ok(extension,'Development extension discovered');
    await extension.activate();assert.equal(extension.isActive,true);
    const commands=await vscode.commands.getCommands(true);
    assert.ok(commands.includes('codementor.open'));assert.ok(commands.includes('codementor.selection'));
    const root=vscode.workspace.workspaceFolders?.[0];assert.ok(root);
    const document=await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root.uri,'retry.ts'));
    const editor=await vscode.window.showTextDocument(document);
    const edited=await editor.edit(builder=>builder.insert(new vscode.Position(0,0),'// synthetic unsaved learning buffer\n'));
    assert.equal(edited,true);assert.equal(document.isDirty,true);
    editor.selection=new vscode.Selection(0,0,1,0);
    await vscode.commands.executeCommand('codementor.selection');
    assert.equal(document.isDirty,true,'Opening Tutor must not save the buffer');
    if(resultFile)await writeFile(resultFile,JSON.stringify({activation:'passed',commands:'passed',unsavedSelectionCommand:'passed',didNotSaveBuffer:'passed',modelCalls:0},null,2));
  }catch(error){
    if(resultFile)await writeFile(resultFile,JSON.stringify({status:'failed',reason:error instanceof assert.AssertionError ? error.message : 'extension host failure'},null,2));
    throw error;
  }
}
