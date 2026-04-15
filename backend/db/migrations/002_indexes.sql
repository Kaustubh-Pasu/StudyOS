CREATE INDEX IF NOT EXISTS idx_study_days_user_date ON study_days(user_id, date);
CREATE INDEX IF NOT EXISTS idx_study_days_topic ON study_days(topic_id);
CREATE INDEX IF NOT EXISTS idx_topics_course ON topics(course_id);
CREATE INDEX IF NOT EXISTS idx_deadlines_course_date ON deadlines(course_id, due_date);
CREATE INDEX IF NOT EXISTS idx_grades_course ON grades(course_id);
