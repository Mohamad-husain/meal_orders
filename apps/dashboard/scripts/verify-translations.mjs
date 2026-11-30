import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const enPath = path.resolve(__dirname, '../src/locales/en.json');
const arPath = path.resolve(__dirname, '../src/locales/ar.json');

const en = JSON.parse(fs.readFileSync(enPath, 'utf8'));
const ar = JSON.parse(fs.readFileSync(arPath, 'utf8'));

function getFlattenedKeys(obj, prefix = '') {
  let keys = [];
  for (const k of Object.keys(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (typeof obj[k] === 'object' && obj[k] !== null && !Array.isArray(obj[k])) {
      keys = keys.concat(getFlattenedKeys(obj[k], full));
    } else {
      keys.push(full);
    }
  }
  return keys;
}

const enKeys = new Set(getFlattenedKeys(en));
const arKeys = new Set(getFlattenedKeys(ar));

const missingInAr = [...enKeys].filter(k => !arKeys.has(k));
const missingInEn = [...arKeys].filter(k => !enKeys.has(k));

console.log(`Total EN keys: ${enKeys.size}`);
console.log(`Total AR keys: ${arKeys.size}`);

if (missingInAr.length > 0) {
  console.error('Keys missing in Arabic (ar.json):', missingInAr);
  process.exit(1);
}

if (missingInEn.length > 0) {
  console.error('Keys missing in English (en.json):', missingInEn);
  process.exit(1);
}

console.log('Parity check passed! 100% key match between en.json and ar.json.');
