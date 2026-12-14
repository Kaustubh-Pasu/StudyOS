const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');
const { receiveDocument, readDocument } = require('../lib/uploads');
const { sendError } = require('../lib/errors');

const MB = 1024 * 1024;
const SAMPLES = path.join(__dirname, '../../../docs/sample-syllabi');
const SAMPLE = path.join(SAMPLES, 'cs2114-data-structures.pdf');

const app = express();
app.post('/', receiveDocument, async (req, res) => {
  try {
    res.json(await readDocument(req));
  } catch (err) {
    sendError(res, err, 'Test error', 'Unexpected.');
  }
});

const send = () => request(app).post('/');
const sendFile = (content, filename = 'a.pdf') => send().attach('syllabus', content, { filename });

// A valid PDF with one page and nothing on it, like a scan without its text.
function blankPdf() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  const start = pdf.length;
  pdf += `xref\n0 4\n0000000000 65535 f \n${offsets.join('')}`;
  return Buffer.from(`${pdf}trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
}

it('reads the text of a PDF', async () => {
  const res = await sendFile(fs.readFileSync(SAMPLE), 'cs2114.pdf');
  expect(res.status).toBe(200);
  expect(res.body.fileName).toBe('cs2114.pdf');
  expect(res.body.text).toContain('Data Structures');
});

// Small files share memory, where pdf-parse used to read the wrong one.
it('reads several small PDFs one after another', async () => {
  const titles = {
    'cs2114-data-structures.pdf': 'Data Structures',
    'math1225-calculus-i.pdf': 'Calculus',
    'psyc1004-intro-psychology.pdf': 'Psychology',
  };
  for (const [name, title] of [...Object.entries(titles), ...Object.entries(titles)]) {
    const res = await sendFile(fs.readFileSync(path.join(SAMPLES, name)), name);
    expect(res.body.text).toContain(title);
  }
});

it('reads pasted text', async () => {
  const res = await send().field('syllabusText', 'Week 1: Übung');
  expect(res.body).toEqual({ text: 'Week 1: Übung', fileName: 'Pasted text' });
});

it('uses the file when both are sent', async () => {
  const res = await sendFile(fs.readFileSync(SAMPLE)).field('syllabusText', 'other');
  expect(res.body.fileName).toBe('a.pdf');
});

it.each(['Übung 1.pdf', '週5 🎓.pdf'])('keeps the name %s', async (name) => {
  const body = new FormData();
  body.append('syllabus', new Blob([fs.readFileSync(SAMPLE)]), name);
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise((resolve) => { server.once('listening', resolve); });
    const res = await fetch(`http://127.0.0.1:${server.address().port}/`, { method: 'POST', body });
    expect((await res.json()).fileName).toBe(name);
  } finally {
    server.close();
  }
});

const NOTHING = 'Choose a PDF or paste some text.';
const UNREADABLE = 'Could not read this request.';
const BAD_PDF =
  "This PDF couldn't be read. It may be damaged, locked, or another kind of file. " +
  'Try another copy, or paste the text instead.';

it.each([
  ['nothing', () => send().field('courseName', 'X'), 400, NOTHING],
  ['blank text', () => send().field('syllabusText', ' \n '), 400, NOTHING],
  ['a file that is not a PDF', () => sendFile(Buffer.from('PK a Word document')), 400, BAD_PDF],
  ['an empty file', () => sendFile(Buffer.alloc(0)), 400, BAD_PDF],
  ['half a PDF', () => sendFile(fs.readFileSync(SAMPLE).subarray(0, 3000)), 400, BAD_PDF],
  ['a PDF without text', () => sendFile(blankPdf()), 400,
    'This PDF has no readable text. Paste the text instead.'],
  ['a second file', () => sendFile(blankPdf()).attach('syllabus', blankPdf(), 'b.pdf'), 400, UNREADABLE],
  ['a file in another field', () => send().attach('other', blankPdf(), 'a.pdf'), 400, UNREADABLE],
  ['a JSON body', () => send().send({ syllabusText: 'Week 1' }), 400, UNREADABLE],
  ['no body', () => send(), 400, UNREADABLE],
  ['a file over 20 MB', () => sendFile(Buffer.alloc(21 * MB)), 413,
    'This file is too big. The limit is 20 MB.'],
  ['text over 1 MB', () => send().field('syllabusText', 'x'.repeat(1.1 * MB)), 413,
    'This text is too long. The limit is 1 MB.'],
  ['an outline over 1 MB', () => send().field('outline', 'x'.repeat(1.1 * MB)), 413,
    'This course is too big to add files to.'],
])('refuses %s', async (_what, makeRequest, status, error) => {
  const res = await makeRequest();
  expect(res.status).toBe(status);
  expect(res.body).toEqual({ error });
});
