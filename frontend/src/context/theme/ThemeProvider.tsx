import { Theme as CarbonTheme } from '@carbon/react';
import { useEffect, useState, type ReactNode } from 'react';

import { type Theme, ThemeContext } from './ThemeContext';

const THEME_KEY = 'csp.theme';

const readTheme = (): Theme => {
  try {
    return window.localStorage.getItem(THEME_KEY) === 'g100' ? 'g100' : 'g10';
  } catch {
    return 'g10';
  }
};

const writeTheme = (theme: Theme) => {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // The preference is optional when storage is unavailable.
  }
};

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(readTheme);

  useEffect(() => {
    document.documentElement.dataset.carbonTheme = theme;
  }, [theme]);

  const toggleTheme = () => {
    const nextTheme = theme === 'g10' ? 'g100' : 'g10';
    setTheme(nextTheme);
    writeTheme(nextTheme);
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      <CarbonTheme theme={theme}>{children}</CarbonTheme>
    </ThemeContext.Provider>
  );
}
