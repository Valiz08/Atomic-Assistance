const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const project = process.argv[2] || 'service';
const task = process.argv[3] || (project === 'Atomic' ? 'dev' : 'start');
if (!['service', 'Atomic'].includes(project) || !['start', 'dev', 'build', 'test', 'lint', 'preview'].includes(task)) {
  console.error('Uso: node run-atomic.cjs service|Atomic start|dev|build|test|lint|preview');
  process.exit(1);
}
const runtime = path.join(__dirname, '.tools/node-runtime/node_modules/node/bin/node.exe');
if (!fs.existsSync(runtime)) {
  console.error('Instala Node local: npm install --prefix .tools/node-runtime node@24.24.0');
  process.exit(1);
}
const npmPath = execFileSync('where.exe', ['npm.cmd'], { encoding: 'utf8', windowsHide: true }).trim().split(/\r?\n/)[0];
const npmCli = path.join(path.dirname(npmPath), 'node_modules/npm/bin/npm-cli.js');
if (!fs.existsSync(npmCli)) throw new Error('No se encuentra el CLI de npm.');
const env = { ...process.env };
const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') || 'PATH';
env[pathKey] = path.dirname(runtime) + path.delimiter + (env[pathKey] || '');
const child = spawn(runtime, [npmCli, 'run', task], { cwd: path.join(__dirname, project), env, stdio: 'inherit' });
child.once('error', error => { console.error(error.message); process.exitCode = 1; });
child.once('exit', code => { process.exitCode = code ?? 1; });
