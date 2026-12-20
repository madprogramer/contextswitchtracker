'use client';

import { useId } from 'react';
import { ALLOWED_ACCEPT, formatBytes } from '../lib';

interface StagedFilesPickerProps {
  files: File[];
  onChange: (files: File[]) => void;
  disabled?: boolean;
}

/**
 * Picks files before the owning task/event/goal exists. The parent uploads
 * them after the row is inserted.
 */
export function StagedFilesPicker({ files, onChange, disabled }: StagedFilesPickerProps) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-xs text-gray-500">
        Photos / PDFs (optional, attached after saving)
      </label>
      <input
        id={id}
        type="file"
        multiple
        accept={ALLOWED_ACCEPT}
        disabled={disabled}
        className="block text-xs"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (picked.length > 0) onChange([...files, ...picked]);
        }}
      />
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-1">
          {files.map((file, index) => (
            <li key={`${file.name}-${file.size}-${index}`} className="flex items-center gap-1 rounded bg-gray-100 px-2 py-0.5 text-[11px]">
              <span className="max-w-[160px] truncate" title={file.name}>{file.name}</span>
              <span className="text-gray-400">{formatBytes(file.size)}</span>
              <button
                type="button"
                className="text-gray-500 hover:text-black disabled:opacity-50"
                disabled={disabled}
                onClick={() => onChange(files.filter((_, i) => i !== index))}
                aria-label={`Remove ${file.name}`}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
