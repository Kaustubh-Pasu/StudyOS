// @vitest-environment jsdom
import { useState } from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import DocumentInput from './DocumentInput';
import { NO_DOCUMENT } from '../lib/documents';
import { toJpeg } from '../lib/images';

vi.mock('../lib/images', async (original) => ({ ...(await original()), toJpeg: vi.fn() }));

const image = (name) => new File([name], name, { type: 'image/png' });
const PDF = new File(['%PDF'], 'syllabus.pdf', { type: 'application/pdf' });

let current;
function Form() {
  const [document, setDocument] = useState(NO_DOCUMENT);
  current = document;
  return <DocumentInput document={document} onChange={setDocument} />;
}

beforeEach(() => {
  toJpeg.mockReset().mockImplementation(async (file) => new Blob([`jpeg of ${file.name}`]));
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({ provider: 'x', providers: [{ id: 'x', label: 'Some AI', baseUrl: '' }] }),
  })));
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
  render(<Form />);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const kind = (name) => fireEvent.click(screen.getByRole('button', { name }));
const choosePhotos = (...names) =>
  fireEvent.change(screen.getByLabelText('Photos'), { target: { files: names.map(image) } });
const drop = (label, ...files) =>
  fireEvent.drop(screen.getByLabelText(label).closest('.dropzone'), { dataTransfer: { files } });
const names = () => current.photos.map((photo) => photo.name);
const ready = () => waitFor(() => expect(current.photos.every((photo) => photo.jpeg)).toBe(true));

describe('photos', () => {
  it('are converted, listed in order, and can be moved and removed', async () => {
    kind('Add photos');
    choosePhotos('a.png', 'b.png', 'c.png');
    expect(names()).toEqual(['a.png', 'b.png', 'c.png']);
    await ready();

    fireEvent.click(screen.getByRole('button', { name: 'Move a.png later' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove c.png' }));
    expect(names()).toEqual(['b.png', 'a.png']);
    expect(screen.getByRole('button', { name: 'Move b.png earlier' }).disabled).toBe(true);
  });

  it('are added to the ones chosen before, up to eight', async () => {
    kind('Add photos');
    choosePhotos('1', '2', '3', '4', '5');
    await ready();
    choosePhotos('6', '7', '8', '9', '10');
    expect(names()).toHaveLength(8);
    expect(screen.getByRole('alert').textContent).toContain('up to 8 photos');
    expect(screen.queryByLabelText('Photos')).toBeNull();
    await ready();
  });

  it('that cannot be opened are left out, with the reason', async () => {
    toJpeg.mockRejectedValueOnce(new Error("bad.png couldn't be opened."));
    kind('Add photos');
    choosePhotos('bad.png', 'good.png');
    expect((await screen.findByRole('alert')).textContent).toBe("bad.png couldn't be opened.");
    await ready();
    expect(names()).toEqual(['good.png']);
  });

  it('say who will receive them', async () => {
    kind('Add photos');
    await screen.findByText('Photos are sent to Some AI to be read. StudyOS keeps only their names.');
  });
});

describe('dropped files', () => {
  it('switch to the kind they are', async () => {
    drop('PDF file', image('a.png'));
    expect(current.mode).toBe('photos');
    await ready();
    drop('Photos', PDF);
    expect(current).toMatchObject({ mode: 'pdf', file: PDF });
    expect(names()).toEqual(['a.png']);
  });
});
