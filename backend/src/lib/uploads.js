const multer = require('multer');
const pdfParse = require('pdf-parse');
const { RequestError, sendError } = require('./errors');

// Receives the one document a student adds to a course: a PDF, or pasted text.
// Everything stays in memory, and neither the text nor the file name is logged.

const MB = 1024 * 1024;
const MAX_FILE_MB = 20;
const PASTED_TEXT = 'Pasted text';

const TOO_LONG = {
  syllabusText: 'This text is too long. The limit is 1 MB.',
  outline: 'This course is too big to add files to.',
};

const receive = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: MAX_FILE_MB * MB, fieldSize: MB },
}).single('syllabus');

function toRequestError(err) {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return new RequestError(`This file is too big. The limit is ${MAX_FILE_MB} MB.`, 413);
  }
  if (err?.code === 'LIMIT_FIELD_VALUE' && TOO_LONG[err.field]) {
    return new RequestError(TOO_LONG[err.field], 413);
  }
  return new RequestError('Could not read this request.');
}

// Express middleware. Answers problems itself, with the right status and message.
function receiveDocument(req, res, next) {
  if (!req.is('multipart/form-data')) return sendError(res, toRequestError());
  return receive(req, res, (err) => (err ? sendError(res, toRequestError(err)) : next()));
}

// The text and name of the received document. A file wins over pasted text.
async function readDocument({ file, body }) {
  if (file) return { text: await readPdf(file.buffer), fileName: decodeName(file.originalname) };
  const text = body.syllabusText;
  if (typeof text !== 'string' || !text.trim()) {
    throw new RequestError('Choose a PDF or paste some text.');
  }
  return { text, fileName: PASTED_TEXT };
}

// pdf-parse gets a plain Uint8Array because it reads all the memory behind a Buffer.
// Node keeps small Buffers together in shared memory, so a PDF under about 32 KB
// would be mixed up with other data.
async function readPdf(buffer) {
  const { text } = await pdfParse(new Uint8Array(buffer)).catch(() => {
    throw new RequestError(
      "This PDF couldn't be read. It may be damaged, locked, or another kind of file. " +
        'Try another copy, or paste the text instead.'
    );
  });
  if (!text.trim()) {
    throw new RequestError('This PDF has no readable text. Paste the text instead.');
  }
  return text;
}

// Browsers send the name as UTF-8, but multer reads it as latin1.
function decodeName(name) {
  return Buffer.from(name, 'latin1').toString('utf8');
}

module.exports = { receiveDocument, readDocument };
