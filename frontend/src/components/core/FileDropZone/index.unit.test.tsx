import { render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';

import FileDropZone from './index';

const makeFile = () => new File(['x'], 'f.xml', { type: 'text/xml' });

describe('FileDropZone', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the default description and button label', () => {
    render(<FileDropZone onFilesSelected={vi.fn()} />);
    expect(screen.getByText('Select or drag and drop files to upload.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Browse files' })).toBeTruthy();
  });

  it('renders a custom description and button label when passed', () => {
    render(<FileDropZone onFilesSelected={vi.fn()} description="Custom description" buttonLabel="Pick a file" />);
    expect(screen.getByText('Custom description')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pick a file' })).toBeTruthy();
  });

  it('opens the file picker when the browse button is clicked', () => {
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click');
    render(<FileDropZone onFilesSelected={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Browse files' }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('does not open the file picker when disabled and the button is clicked', () => {
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click');
    render(<FileDropZone onFilesSelected={vi.fn()} disabled />);
    // Disabled Carbon button won't fire onClick; call the handler path via the DOM anyway.
    fireEvent.click(screen.getByRole('button', { name: 'Browse files' }));
    expect(clickSpy).not.toHaveBeenCalled();
  });

  it('fires onFilesSelected and resets the input value when a file is selected', () => {
    const onFilesSelected = vi.fn();
    const { container } = render(<FileDropZone onFilesSelected={onFilesSelected} />);
    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    const file = makeFile();

    fireEvent.change(input, { target: { files: [file] } });

    expect(onFilesSelected).toHaveBeenCalledTimes(1);
    expect(onFilesSelected).toHaveBeenCalledWith([file]);
    expect(input.multiple).toBe(true);
    expect(input.value).toBe('');
  });

  it('does not fire onFilesSelected when the change has no files', () => {
    const onFilesSelected = vi.fn();
    const { container } = render(<FileDropZone onFilesSelected={onFilesSelected} />);
    const input = container.querySelector('input[type=file]') as HTMLInputElement;

    fireEvent.change(input, { target: { files: [] } });

    expect(onFilesSelected).not.toHaveBeenCalled();
  });

  it('adds the dragging class on dragOver and removes it on dragLeave', () => {
    const { container } = render(<FileDropZone onFilesSelected={vi.fn()} />);
    const zone = container.querySelector('.file-drop-zone') as HTMLElement;

    fireEvent.dragOver(zone);
    expect(zone.classList.contains('file-drop-zone--dragging')).toBe(true);

    fireEvent.dragLeave(zone);
    expect(zone.classList.contains('file-drop-zone--dragging')).toBe(false);
  });

  it('fires onFilesSelected on drop', () => {
    const onFilesSelected = vi.fn();
    const { container } = render(<FileDropZone onFilesSelected={onFilesSelected} />);
    const zone = container.querySelector('.file-drop-zone') as HTMLElement;
    const file = makeFile();

    const second = new File(['y'], 'second.xml');
    fireEvent.drop(zone, { dataTransfer: { files: [file, second] } });

    expect(onFilesSelected).toHaveBeenCalledTimes(1);
    expect(onFilesSelected).toHaveBeenCalledWith([file, second]);
  });

  it('does not add the dragging class on dragOver when disabled', () => {
    const { container } = render(<FileDropZone onFilesSelected={vi.fn()} disabled />);
    const zone = container.querySelector('.file-drop-zone') as HTMLElement;

    fireEvent.dragOver(zone);
    expect(zone.classList.contains('file-drop-zone--dragging')).toBe(false);
  });

  it('does not fire onFilesSelected on drop when disabled', () => {
    const onFilesSelected = vi.fn();
    const { container } = render(<FileDropZone onFilesSelected={onFilesSelected} disabled />);
    const zone = container.querySelector('.file-drop-zone') as HTMLElement;

    fireEvent.drop(zone, { dataTransfer: { files: [makeFile()] } });

    expect(onFilesSelected).not.toHaveBeenCalled();
  });
});
