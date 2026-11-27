const esbuild = require('esbuild');
const fs = require('node:fs');
fs.mkdirSync('apps/vscode-extension/out',{recursive:true});
esbuild.buildSync({
  entryPoints:['apps/vscode-extension/src/extension.ts'],
  outfile:'apps/vscode-extension/out/extension.js',
  bundle:true,platform:'node',format:'cjs',target:'node22',sourcemap:false,
  external:['vscode','sql.js'],logLevel:'info',
});
fs.copyFileSync('node_modules/sql.js/dist/sql-wasm.js','apps/vscode-extension/out/sql-wasm.js');
fs.copyFileSync('node_modules/sql.js/dist/sql-wasm.wasm','apps/vscode-extension/out/sql-wasm.wasm');
const output = 'apps/vscode-extension/out/extension.js';
fs.writeFileSync(output,fs.readFileSync(output,'utf8').replaceAll('require("sql.js")','require("./sql-wasm.js")'));
