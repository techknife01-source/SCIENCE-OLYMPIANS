import { useState } from 'react';
import { Atom } from 'lucide-react';

interface ImageWithFallbackProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackTitle?: string;
}

export function ImageWithFallback({
  src,
  alt,
  className = '',
  fallbackTitle,
}: ImageWithFallbackProps) {
  const [errored, setErrored] = useState(false);

  if (!src || errored) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-blue-50 via-slate-50 to-violet-50 dark:from-slate-900 dark:via-slate-900 dark:to-violet-950/40 text-blue-700 dark:text-blue-300 border border-slate-200 dark:border-slate-800 ${className}`}
      >
        <Atom className="w-8 h-8 mb-2 opacity-70" />
        <span className="text-xs font-medium px-3 text-center opacity-80">
          {fallbackTitle || alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className={className}
    />
  );
}
