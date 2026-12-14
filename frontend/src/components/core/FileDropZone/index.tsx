import { useRef, useState, type DragEvent, type FC } from 'react';

import './index.scss';

interface FileDropZoneProps {
  onFilesSelected: (files: File[]) => void;
  accept?: string;
  description?: string;
  buttonLabel?: string;
  disabled?: boolean;
  id?: string;
  describedBy?: string;
}

const FileDropZone: FC<FileDropZoneProps> = ({
  onFilesSelected,
  accept = '.xml',
  description = 'Select or drag and drop files to upload.',
  buttonLabel = 'Browse files',
  disabled = false,
  id,
  describedBy,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const openPicker = () => {
    if (!disabled) inputRef.current?.click();
  };

  const handleFile = (fileList: FileList | null) => {
    if (fileList?.length) onFilesSelected(Array.from(fileList));
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!disabled) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (!disabled) handleFile(e.dataTransfer.files);
  };

  return (
    <div
      className={`file-drop-zone${isDragging ? ' file-drop-zone--dragging' : ''}${
        disabled ? ' file-drop-zone--disabled' : ''
      }`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <button
        id={id}
        type="button"
        className="file-drop-zone__button"
        aria-label={buttonLabel}
        aria-describedby={describedBy}
        onClick={openPicker}
        disabled={disabled}
      >
        {description}
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={accept}
        className="file-drop-zone__input"
        disabled={disabled}
        onChange={(e) => {
          handleFile(e.target.files);
          // Reset so selecting the same file again still fires onChange.
          e.target.value = '';
        }}
      />
    </div>
  );
};

export default FileDropZone;
