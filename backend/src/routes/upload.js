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

// POST /upload — read a PDF, photos or pasted text with the AI and save the course.
// The answer also says which photos couldn't be read, which isn't stored.
router.post('/', receiveDocument, async (req, res) => {
  try {
    const courseName = (req.body.courseName || 'Untitled Course').trim();
    const document = await readDocument(req);
    const { modules, unreadableImages = [] } = await parseSyllabus(document);

    const readNames = document.fileNames.filter((name) => !unreadableImages.includes(name));
    const createdAt = new Date().toISOString();
    const course = createCourse({
      id: generateCourseId(courseName),
      name: courseName,
      createdAt,
      files: readNames.map((name) => ({ name, addedAt: createdAt })),
      modules,
    });

    res.json({ ...describeCourse(course), fromImages: Boolean(document.images), unreadableImages });
  } catch (err) {
    sendError(res, err, 'Upload error', 'Failed to process syllabus.');
  }
});

module.exports = router;
