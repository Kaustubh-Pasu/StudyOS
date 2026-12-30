import { createContext, useContext } from 'react';

// Every course has one color wherever it appears. Colors are given out in the order of the
// course list, so two courses only share one when there are more than eight.
// `--course-1` to `--course-8` are in index.css.
const COLOR_COUNT = 8;

const CourseOrder = createContext([]);
export const CourseOrderProvider = CourseOrder.Provider; // value: every course id, in order

// A course that isn't in the list yet gets a color from its id until it is.
function hash(id) {
  let sum = 0;
  for (let i = 0; i < id.length; i += 1) sum = (sum * 31 + id.charCodeAt(i)) >>> 0;
  return sum;
}

export function courseColorNumber(order, id) {
  const index = order.indexOf(id);
  return ((index === -1 ? hash(id) : index) % COLOR_COUNT) + 1;
}

// Returns a function that gives the style for an element about a course. Its CSS then
// uses `var(--course)`.
export function useCourseStyle() {
  const order = useContext(CourseOrder);
  return (id) => ({ '--course': `var(--course-${courseColorNumber(order, id)})` });
}
