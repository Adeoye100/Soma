import React from 'react';
import { Moon, Sun, Monitor } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTheme, type ThemeMode } from '@/context/ThemeContext';

export interface ThemeToggleProps {
  className?: string;
  /** When true, flips directly between Light and Dark on every click without a silent System step. */
  directToggle?: boolean;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ className, directToggle = false }) => {
  const { mode, resolved, setMode } = useTheme();

  const cycleTheme = () => {
    if (directToggle) {
      setMode(resolved === 'dark' ? 'light' : 'dark');
      return;
    }
    if (mode === 'dark') {
      setMode('light');
    } else if (mode === 'light') {
      setMode('system');
    } else {
      setMode('dark');
    }
  };

  const getNextModeName = () => {
    if (directToggle) {
      return resolved === 'dark' ? 'light' : 'dark';
    }
    if (mode === 'dark') return 'light';
    if (mode === 'light') return 'system';
    return 'dark';
  };

  const renderIcon = () => {
    if (!directToggle && mode === 'system') {
      return <Monitor className="size-4 sm:size-5" aria-hidden="true" />;
    }
    if (resolved === 'dark') {
      return <Moon className="size-4 sm:size-5" aria-hidden="true" />;
    }
    return <Sun className="size-4 sm:size-5" aria-hidden="true" />;
  };

  const activeLabel = directToggle ? resolved : mode;

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={cycleTheme}
      className={className}
      aria-label={`Switch to ${getNextModeName()} mode (current: ${activeLabel})`}
      title={`Switch to ${getNextModeName()} mode`}
    >
      {renderIcon()}
      <span className="sr-only">Switch theme</span>
    </Button>
  );
};

export default ThemeToggle;
