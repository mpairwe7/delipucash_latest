/**
 * Regression tests for survey import preview (POST /api/surveys/import/preview).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { previewImport } from '../controllers/surveyImportController.mjs';

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}
function fileReq(name, content, mimetype = 'text/csv') {
  return { file: { originalname: name, buffer: Buffer.from(content, 'utf-8'), mimetype } };
}
const next = (err) => { if (err) throw err; };

test('CSV import normalizes legacy aliases to the renderer vocabulary', async () => {
  const csv =
    'text,type,options,required\n' +
    '"Pick one",multiple_choice,"A|B|C",true\n' +
    '"Tell us more",textarea,,false\n' +
    '"Rate us",nps,,true';
  const res = makeRes();
  await previewImport(fileReq('survey.csv', csv), res, next);

  assert.equal(res.statusCode, 200);
  const types = res.body.questions.map((q) => q.type);
  assert.deepEqual(types, ['radio', 'paragraph', 'rating']);
});

test('JSON import normalizes aliases too', async () => {
  const json = JSON.stringify({
    title: 'T',
    questions: [
      { text: 'Pick', type: 'multiple_choice', options: ['A', 'B'] },
      { text: 'Slide', type: 'slider' },
    ],
  });
  const res = makeRes();
  await previewImport(fileReq('survey.json', json, 'application/json'), res, next);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.questions.map((q) => q.type), ['radio', 'rating']);
});

test('an unknown type still falls back to text with a warning', async () => {
  const csv = 'text,type\n"Hmm",hologram';
  const res = makeRes();
  await previewImport(fileReq('survey.csv', csv), res, next);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.questions[0].type, 'text');
  assert.match(res.body.warnings.join(' '), /hologram/i);
});

test('a binary (.xlsx) upload is rejected with a clear message — no Excel parser', async () => {
  const res = makeRes();
  await previewImport(
    { file: { originalname: 'survey.xlsx', buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01]), mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } },
    res, next,
  );

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /binary|unsupported encoding/i);
});

test('a quoted CSV cell spanning multiple lines stays one field', async () => {
  const csv = 'text,type\n"Line one\nLine two",paragraph';
  const res = makeRes();
  await previewImport(fileReq('survey.csv', csv), res, next);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.questions.length, 1);
  assert.ok(res.body.questions[0].text.includes('Line one'));
  assert.ok(res.body.questions[0].text.includes('Line two'));
});
