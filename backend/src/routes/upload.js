const express = require('express');
const multer = require('multer');
const pdfParse = require('pdf-parse');
const { parseSyllabus, parseModuleSupplement } = require('../services/ai');
const { createCourse, getCourse, updateModules } = require('../db/courses');
const { transaction } = require('../db');
const { isValidCourseId } = require('../lib/paths');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

function generateCourseId(name) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'course';
  return `${slug}-${Date.now().toString(36)}`;
}

function flaggedModuleNames(course) {
  return course.modules.filter((mod) => mod.concepts.length === 0).map((mod) => mod.name);
}

// The course's modules with each empty one filled from the supplement for its
// name. A module that already has concepts is never touched, so two modules
// sharing a name only change if they are empty.
function fillEmptyModules(modules, supplementResult) {
  const conceptsByName = new Map(supplementResult.modules.map((mod) => [mod.name, mod.concepts]));
  return modules.map((mod) => {
    const concepts = conceptsByName.get(mod.name);
    return mod.concepts.length === 0 && concepts?.length > 0 ? { ...mod, concepts } : mod;
  });
}

// POST /upload — accept PDF or pasted text, call the AI, save the course
router.post('/', upload.single('syllabus'), async (req, res) => {
  try {
    const courseName = (req.body.courseName || 'Untitled Course').trim();
    let syllabusText = '';

    if (req.file) {
      const pdf = await pdfParse(req.file.buffer);
      syllabusText = pdf.text;
    } else if (req.body.syllabusText) {
      syllabusText = req.body.syllabusText;
    } else {
      return res.status(400).json({ error: 'Provide a PDF file or pasted syllabus text.' });
    }

    if (!syllabusText.trim()) {
      return res.status(400).json({ error: 'Syllabus appears to be empty.' });
    }

    const parsed = await parseSyllabus(syllabusText);
    const courseId = generateCourseId(courseName);
    const course = createCourse({
      id: courseId,
      name: courseName,
      createdAt: new Date().toISOString(),
      modules: parsed.modules,
    });

    res.json({ courseId, ...course, flaggedModules: flaggedModuleNames(course) });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Failed to process syllabus.' });
  }
});

// PATCH /upload/confirm/:courseId — save the user's edited modules
router.patch('/confirm/:courseId', express.json(), (req, res) => {
  try {
    const { courseId } = req.params;
    if (!isValidCourseId(courseId)) {
      return res.status(400).json({ error: 'Invalid course id.' });
    }

    const { modules } = req.body;

    if (!Array.isArray(modules)) {
      return res.status(400).json({ error: 'modules must be an array.' });
    }

    const saved = updateModules(courseId, modules, { confirmedAt: new Date().toISOString() });
    if (!saved) {
      return res.status(404).json({ error: 'Course not found.' });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('Confirm error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /upload/supplement — parse supplemental material for flagged modules, merge back
router.post('/supplement', upload.single('syllabus'), async (req, res) => {
  try {
    const { courseId, moduleNames: moduleNamesRaw } = req.body;

    if (!courseId) {
      return res.status(400).json({ error: 'courseId is required.' });
    }
    if (!isValidCourseId(courseId)) {
      return res.status(400).json({ error: 'Invalid course id.' });
    }

    let moduleNames;
    try {
      moduleNames = JSON.parse(moduleNamesRaw);
    } catch {
      return res.status(400).json({ error: 'moduleNames must be a JSON array.' });
    }

    if (!Array.isArray(moduleNames) || moduleNames.length === 0) {
      return res.status(400).json({ error: 'moduleNames must be a non-empty array.' });
    }

    let supplementText = '';
    if (req.file) {
      const pdf = await pdfParse(req.file.buffer);
      supplementText = pdf.text;
    } else if (req.body.syllabusText) {
      supplementText = req.body.syllabusText;
    } else {
      return res.status(400).json({ error: 'Provide a PDF file or pasted text.' });
    }

    if (!supplementText.trim()) {
      return res.status(400).json({ error: 'Supplemental material appears to be empty.' });
    }

    if (!getCourse(courseId)) {
      return res.status(404).json({ error: 'Course not found.' });
    }

    const supplementResult = await parseModuleSupplement(moduleNames, supplementText);

    // The course is read again now: it may have been edited, or deleted, while
    // the AI was answering.
    const course = transaction(() => {
      const current = getCourse(courseId);
      return current && updateModules(courseId, fillEmptyModules(current.modules, supplementResult));
    });
    if (!course) {
      return res.status(404).json({ error: 'Course not found.' });
    }

    res.json({ courseId, ...course, flaggedModules: flaggedModuleNames(course) });
  } catch (err) {
    console.error('Supplement error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Failed to process supplement.' });
  }
});

module.exports = router;
