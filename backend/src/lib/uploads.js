const multer = require('multer');
const pdfParse = require('pdf-parse');
const { RequestError, sendError } = require('./errors');
const { describeImage } = require('./images');

// Receives the one document a student adds to a course: a PDF, a set of images, or pasted
// text. Everything stays in memory, and neither the contents nor the names are logged.

const MB = 1024 * 1024;
const MAX_FILE_MB = 20;
const MAX_IMAGES = 8; // the most Mistral takes in one request
const MAX_IMAGES_MB = 12; // together; providers limit the size of a whole request
const PASTED_TEXT = 'Pasted text';

const TOO_LONG = {
  syllabusText: 'This text is too long. The limit is 1 MB.',
  outline: 'This course is too big to add files to.',
};

const receive = multer({
  storage: multer.memoryStorage(),
  limits: { files: MAX_IMAGES + 1, fileSize: MAX_FILE_MB * MB, fieldSize: MB },
}).fields([{ name: 'syllabus', maxCount: 1 }, { name: 'images', maxCount: MAX_IMAGES }]);

function toRequestError(err) {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return new RequestError(`This file is too big. The limit is ${MAX_FILE_MB} MB.`, 413);
  }
  if (err?.code === 'LIMIT_FIELD_VALUE' && TOO_LONG[err.field]) {
    return new RequestError(TOO_LONG[err.field], 413);
  }
  if (err?.code === 'LIMIT_FILE_COUNT' || (err?.code === 'LIMIT_UNEXPECTED_FILE' && err.field === 'images')) {
    return new RequestError(`Add up to ${MAX_IMAGES} photos at a time.`);
  }
  return new RequestError('Could not read this request.');
}

// Express middleware. Answers problems itself, with the right status and message.
function receiveDocument(req, res, next) {
  if (!req.is('multipart/form-data')) return sendError(res, toRequestError());
  return receive(req, res, (err) => (err ? sendError(res, toRequestError(err)) : next()));
}

// The received document as { fileNames, text } or { fileNames, images }, with each image as
// { mimeType, width, height, data }, where data is base64. A PDF wins over images, and
// images win over pasted text.
async function readDocument({ files, body }) {
  const [pdf] = files?.syllabus ?? [];
  if (pdf) return { fileNames: [decodeName(pdf.originalname)], text: await readPdf(pdf.buffer) };
  if (files?.images) return readImages(files.images);
  const text = body.syllabusText;
  if (typeof text !== 'string' || !text.trim()) {
    throw new RequestError('Choose a PDF, add photos, or paste some text.');
  }
  return { fileNames: [PASTED_TEXT], text };
}

function readImages(files) {
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (totalBytes > MAX_IMAGES_MB * MB) {
    throw new RequestError(
      `These photos are too big together. The limit is ${MAX_IMAGES_MB} MB. Add fewer at a time.`,
      413
    );
  }
  const fileNames = files.map((file) => decodeName(file.originalname));
  const images = files.map(({ buffer }, i) => {
    const description = describeImage(buffer);
    if (!description) {
      throw new RequestError(`${fileNames[i]} isn't a PNG, JPEG or WebP image, or it is damaged.`);
    }
    return { ...description, data: buffer.toString('base64') };
  });
  return { fileNames, images };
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
    throw new RequestError(
      'This PDF has no readable text. Add photos or screenshots of its pages instead.'
    );
  }
  return text;
}

// Browsers send the name as UTF-8, but multer reads it as latin1.
function decodeName(name) {
  return Buffer.from(name, 'latin1').toString('utf8');
}

module.exports = { receiveDocument, readDocument, MAX_IMAGES };
