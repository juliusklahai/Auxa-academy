import { describe, expect, it } from 'vitest';
import { humanError } from './copy';

describe('humanError', () => {
  it('turns network failures into a next step', () => {
    expect(humanError(new TypeError('Failed to fetch'), 'Saving')).toBe("Saving didn't work because you're offline. Check your connection and try again.");
  });
  it('hides raw technical text', () => {
    expect(humanError(new Error('TypeError: undefined is not an object (evaluating x.y)'), 'Drawing the score')).toBe("Drawing the score didn't work. Try again in a moment.");
    expect(humanError(new Error('new row violates row-level security policy'), 'Joining')).toContain('sign in again');
  });
  it('keeps our own full sentences', () => {
    expect(humanError(new Error('That class code does not exist.'), 'Joining')).toBe('That class code does not exist.');
  });
});
