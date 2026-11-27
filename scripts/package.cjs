const {createVSIX} = require('@vscode/vsce');
const fs = require('node:fs');
fs.mkdirSync('artifacts',{recursive:true});
createVSIX({
  cwd:'apps/vscode-extension',
  packagePath:require('node:path').resolve('artifacts/codementor-0.1.0.vsix'),
  dependencies:false,allowMissingRepository:true,skipLicense:true,
}).catch(error=>{console.error('VSIX packaging failed:',error.message);process.exitCode=1;});
