import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildOpenApiDocument } from '../lib/openapi.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../openapi');
const outFile = path.join(outDir, 'openapi.json');

const doc = buildOpenApiDocument();
await fs.mkdir(outDir, { recursive: true });
await fs.writeFile(outFile, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');

console.log(
  `Generated OpenAPI ${doc.openapi} spec at ${outFile} (${Object.keys(doc.paths).length} paths, ${Object.keys(doc.components.schemas).length} schemas)`,
);
