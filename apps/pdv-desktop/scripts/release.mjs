// Publica uma versão nova do PDV para os caixas se atualizarem sozinhos.
//
//   node scripts/release.mjs "o que mudou nesta versão"
//
// 1. Gera o instalador assinado (chave em ~/.tauri/balcao-certo-pdv.key —
//    sem ela os caixas recusam a atualização; guarde uma cópia em lugar seguro).
// 2. Copia o instalador para apps/web/public/pdv/ e escreve o latest.json que o
//    PDV consulta. O painel (Vercel) publica isso no próximo push.
// 3. Deixa uma cópia na Área de Trabalho, para instalar à mão num caixa novo.
//
// Antes de rodar: suba o "version" em src-tauri/tauri.conf.json.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const conf = JSON.parse(fs.readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
const version = conf.version;
const notes = process.argv[2] ?? `Versão ${version}`;
const keyPath = path.join(os.homedir(), '.tauri', 'balcao-certo-pdv.key');
if (!fs.existsSync(keyPath)) throw new Error(`Chave de assinatura não encontrada em ${keyPath}`);

execSync('pnpm tauri build', {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, TAURI_SIGNING_PRIVATE_KEY: keyPath, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '' },
});

const bundleDir = path.join(root, 'src-tauri/target/release/bundle/nsis');
const setupName = `${conf.productName}_${version}_x64-setup.exe`;
const setup = path.join(bundleDir, setupName);
const signature = fs.readFileSync(`${setup}.sig`, 'utf8').trim();

const publicDir = path.resolve(root, '../web/public/pdv');
fs.mkdirSync(publicDir, { recursive: true });
for (const f of fs.readdirSync(publicDir)) {
  if (f.endsWith('.exe')) fs.rmSync(path.join(publicDir, f)); // só a versão atual fica publicada
}
const publicName = `Balcao-Certo-PDV_${version}_x64-setup.exe`;
fs.copyFileSync(setup, path.join(publicDir, publicName));

const latest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': {
      signature,
      url: `https://balcao-certo-web-two.vercel.app/pdv/${publicName}`,
    },
  },
};
fs.writeFileSync(path.join(publicDir, 'latest.json'), JSON.stringify(latest, null, 2) + '\n');

const desktop = path.join(os.homedir(), 'OneDrive', 'Área de Trabalho');
if (fs.existsSync(desktop)) fs.copyFileSync(setup, path.join(desktop, setupName));

console.log(`\nPDV ${version} pronto. Faça commit e push de apps/web/public/pdv/ para os caixas receberem.`);
