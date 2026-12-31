import { render, screen, act } from '@testing-library/react';
import { beforeEach, describe, it, expect, vi } from 'vitest';

vi.mock('@carbon/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@carbon/react')>();
  return {
    ...actual,
    Theme: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  };
});

import { ThemeProvider } from './ThemeProvider';
import { useTheme } from './useTheme';

function Consumer() {
  const { theme, toggleTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      <button onClick={toggleTheme}>toggle</button>
    </div>
  );
}

describe('ThemeProvider', () => {
  beforeEach(() => window.localStorage.clear());

  it('provides g10 as the default theme', () => {
    render(
      <ThemeProvider>
        <Consumer />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('theme').textContent).toBe('g10');
  });

  it('toggles from g10 to g100', () => {
    render(
      <ThemeProvider>
        <Consumer />
      </ThemeProvider>,
    );
    act(() => screen.getByText('toggle').click());
    expect(screen.getByTestId('theme').textContent).toBe('g100');
  });

  it('toggles back from g100 to g10', () => {
    render(
      <ThemeProvider>
        <Consumer />
      </ThemeProvider>,
    );
    act(() => screen.getByText('toggle').click());
    act(() => screen.getByText('toggle').click());
    expect(screen.getByTestId('theme').textContent).toBe('g10');
  });

  it('sets data-carbon-theme attribute on document root', () => {
    render(
      <ThemeProvider>
        <Consumer />
      </ThemeProvider>,
    );
    expect(document.documentElement.dataset.carbonTheme).toBe('g10');
  });

  it('keeps the chosen theme for the next visit', () => {
    const firstVisit = render(
      <ThemeProvider>
        <Consumer />
      </ThemeProvider>,
    );
    act(() => screen.getByText('toggle').click());
    firstVisit.unmount();

    render(
      <ThemeProvider>
        <Consumer />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('theme').textContent).toBe('g100');
    expect(document.documentElement.dataset.carbonTheme).toBe('g100');
  });

  it('still changes the theme when storage is unavailable', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    render(
      <ThemeProvider>
        <Consumer />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('theme').textContent).toBe('g10');
    act(() => screen.getByText('toggle').click());
    expect(screen.getByTestId('theme').textContent).toBe('g100');
    getItem.mockRestore();
    setItem.mockRestore();
  });
});
