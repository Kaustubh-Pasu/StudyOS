const express = require('express');
const { parseSyllabus } = require('../services/ai');
const { createCourse } = require('../db/courses');
const { describeCourse } = require('../services/courseEditor');
const { receiveDocument, readDocument } = require('../lib/uploads');
const { sendError } = require('../lib/errors');

const router = express.Router();

function generateCourseId(name) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'course';
  return `${slug}-${Date.now().toString(36)}`;
}

// POST /upload — accept PDF or pasted text, call the AI, save the course
router.post('/', receiveDocument, async (req, res) => {
  try {
    const courseName = (req.body.courseName || 'Untitled Course').trim();
    const { text, fileName } = await readDocument(req);
    const { modules } = await parseSyllabus(text);

    const createdAt = new Date().toISOString();
    const course = createCourse({
      id: generateCourseId(courseName),
      name: courseName,
      createdAt,
      files: [{ name: fileName, addedAt: createdAt }],
      modules,
    });

    res.json(describeCourse(course));
  } catch (err) {
    sendError(res, err, 'Upload error', 'Failed to process syllabus.');
  }
});

module.exports = router;
