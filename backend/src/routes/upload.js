const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const pdfParse = require('pdf-parse');
const { parseSyllabus, parseModuleSupplement } = require('../services/ai');
const { coursesDir, isValidCourseId } = require('../lib/paths');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

function generateCourseId(name) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'course';
  return `${slug}-${Date.now().toString(36)}`;
}

function courseFilePath(courseId) {
  const dir = coursesDir();
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${courseId}.json`);
}

// POST /upload — accept PDF or pasted text, call the AI, write course JSON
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
    const courseData = {
      id: courseId,
      name: courseName,
      createdAt: new Date().toISOString(),
      modules: parsed.modules,
    };

    fs.writeFileSync(courseFilePath(courseId), JSON.stringify(courseData, null, 2));

    const flaggedModules = courseData.modules
      .filter((mod) => mod.concepts.length === 0)
      .map((mod) => mod.name);

    res.json({ courseId, ...courseData, flaggedModules });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Failed to process syllabus.' });
  }
});

// PATCH /upload/confirm/:courseId — save user-edited modules back to course JSON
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

    const filePath = courseFilePath(courseId);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Course not found.' });
    }

    const courseData = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    courseData.modules = modules;
    courseData.confirmedAt = new Date().toISOString();
    fs.writeFileSync(filePath, JSON.stringify(courseData, null, 2));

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

    const filePath = courseFilePath(courseId);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Course not found.' });
    }

    const courseData = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const supplementResult = await parseModuleSupplement(moduleNames, supplementText);

    const supplementByName = {};
    for (const mod of supplementResult.modules) {
      supplementByName[mod.name] = mod;
    }

    // Only replace concepts for modules that currently have zero concepts
    courseData.modules = courseData.modules.map((mod) => {
      const sup = supplementByName[mod.name];
      if (sup && mod.concepts.length === 0 && sup.concepts.length > 0) {
        return { ...mod, concepts: sup.concepts };
      }
      return mod;
    });

    fs.writeFileSync(filePath, JSON.stringify(courseData, null, 2));

    const flaggedModules = courseData.modules
      .filter((mod) => mod.concepts.length === 0)
      .map((mod) => mod.name);

    res.json({ courseId, ...courseData, flaggedModules });
  } catch (err) {
    console.error('Supplement error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Failed to process supplement.' });
  }
});

module.exports = router;
