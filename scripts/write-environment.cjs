const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const outputPath = path.join(rootDir, 'src', 'environments', 'environment.generated.ts');
const defaultApiBaseUrl = 'http://localhost:3000/api';
const rawApiBaseUrl = process.env.SFMS_API_BASE_URL || defaultApiBaseUrl;
const normalizedApiBaseUrl = rawApiBaseUrl.replace(/\/+$/, '');
const isProductionBuild = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;

const escapeForTs = (value) => value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

const fileContent = `export const environment = Object.freeze({
  production: ${isProductionBuild},
  apiBaseUrl: '${escapeForTs(normalizedApiBaseUrl)}'
});
`;

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, fileContent, 'utf8');

console.log(`[sfms-frontend] environment.generated.ts written with API base ${normalizedApiBaseUrl}`);
