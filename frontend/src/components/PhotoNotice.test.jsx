// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import PhotoNotice from './PhotoNotice';

afterEach(cleanup);

const textOf = (props) => render(<PhotoNotice {...props} />).container.textContent;

describe('PhotoNotice', () => {
  it('is only shown after reading photos', () => {
    expect(textOf({ fromImages: false, unreadable: ['a.jpg'] })).toBe('');
    expect(textOf({ fromImages: true })).toContain('Check the names and dates');
  });

  it('names the photos that gave nothing', () => {
    expect(textOf({ fromImages: true, unreadable: ['a.jpg'] })).toContain("a.jpg couldn't be read. Add a sharper photo");
    expect(textOf({ fromImages: true, unreadable: ['a.jpg', 'b.jpg'] })).toContain('a.jpg and b.jpg couldn');
  });
});
