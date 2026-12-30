import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/types/index';
import {
  escapeSpecialChars,
  validateDateValue,
  validateLimit,
  validateNonEmptyString,
  validateNonNegativeNumber,
  validateOffset,
  validatePositiveNumber,
} from '../../src/utils/validators';

describe('validators', () => {
  describe('validateNonEmptyString', () => {
    it('should accept valid non-empty strings', () => {
      expect(validateNonEmptyString('test', 'field')).toBe('test');
      expect(validateNonEmptyString('  test  ', 'field')).toBe('  test  ');
    });

    it('should reject empty strings', () => {
      expect(() => validateNonEmptyString('', 'field')).toThrow(ValidationError);
      expect(() => validateNonEmptyString('   ', 'field')).toThrow(ValidationError);
    });

    it('should reject non-strings', () => {
      expect(() => validateNonEmptyString(123, 'field')).toThrow(ValidationError);
      expect(() => validateNonEmptyString(null, 'field')).toThrow(ValidationError);
    });
  });

  describe('validatePositiveNumber', () => {
    it('should accept positive numbers', () => {
      expect(validatePositiveNumber(1, 'field')).toBe(1);
      expect(validatePositiveNumber(100.5, 'field')).toBe(100.5);
    });

    it('should reject zero and negative numbers', () => {
      expect(() => validatePositiveNumber(0, 'field')).toThrow(ValidationError);
      expect(() => validatePositiveNumber(-1, 'field')).toThrow(ValidationError);
    });

    it('should reject non-finite numbers', () => {
      expect(() => validatePositiveNumber(Number.POSITIVE_INFINITY, 'field')).toThrow(
        ValidationError
      );
      expect(() => validatePositiveNumber(Number.NaN, 'field')).toThrow(ValidationError);
    });
  });

  describe('validateNonNegativeNumber', () => {
    it('should accept zero and positive numbers', () => {
      expect(validateNonNegativeNumber(0, 'field')).toBe(0);
      expect(validateNonNegativeNumber(100, 'field')).toBe(100);
    });

    it('should reject negative numbers', () => {
      expect(() => validateNonNegativeNumber(-1, 'field')).toThrow(ValidationError);
    });
  });

  describe('validateLimit', () => {
    it('should accept valid limits', () => {
      expect(validateLimit(1)).toBe(1);
      expect(validateLimit(200)).toBe(200);
    });

    it('should accept limits over 200, which the engine clamps server-side', () => {
      // SEARCHCRAFT_MAX_RESULT_LIMIT is operator-configurable and the engine
      // clamps rather than rejecting, so the client must not second-guess it.
      expect(validateLimit(201)).toBe(201);
      expect(validateLimit(5000)).toBe(5000);
    });

    it('should reject zero and negative limits', () => {
      expect(() => validateLimit(0)).toThrow(ValidationError);
      expect(() => validateLimit(-1)).toThrow(ValidationError);
    });
  });

  describe('validateOffset', () => {
    it('should accept valid offsets', () => {
      expect(validateOffset(0)).toBe(0);
      expect(validateOffset(100)).toBe(100);
    });

    it('should reject negative offsets', () => {
      expect(() => validateOffset(-1)).toThrow(ValidationError);
    });
  });

  describe('escapeSpecialChars', () => {
    it('should escape special characters', () => {
      expect(escapeSpecialChars('test+query')).toBe('test\\+query');
      expect(escapeSpecialChars('field:value')).toBe('field\\:value');
      expect(escapeSpecialChars('a b c')).toBe('a\\ b\\ c');
    });

    it('should handle strings without special characters', () => {
      expect(escapeSpecialChars('test')).toBe('test');
    });

    // fixtures/query-builder/build.json → QRY-020-escape, QRY-020-escape-plain
    it('escapes every reserved character, including space', () => {
      expect(escapeSpecialChars('C++ (2nd ed.): "Tips" ~ * !')).toBe(
        'C\\+\\+\\ \\(2nd\\ ed.\\)\\:\\ \\"Tips\\"\\ \\~\\ \\*\\ \\!'
      );
      expect(escapeSpecialChars('dark-fantasy_2024')).toBe('dark-fantasy_2024');
    });

    // fixtures/query-builder/build.json → QRY-020-escape-comparison-and-quote
    it('escapes the comparison signs and the single quote', () => {
      expect(escapeSpecialChars(">10 <=5 O'Brien")).toBe("\\>10\\ \\<=5\\ O\\'Brien");
    });

    // fixtures/query-builder/build.json → QRY-020-escape-whitespace-and-leading-minus
    it('escapes every Unicode whitespace character and a leading minus', () => {
      expect(escapeSpecialChars('-a\tb\nc\u00a0d\u2003e\u0085f\u000bg-h')).toBe(
        '\\-a\\\tb\\\nc\\\u00a0d\\\u2003e\\\u0085f\\\u000bg-h'
      );
    });

    // fixtures/query-builder/build.json → QRY-020-escape-reserved-word,
    // QRY-020-escape-reserved-word-lowercase
    it('escapes the first character of an operator word in capitals only', () => {
      for (const word of ['AND', 'OR', 'NOT', 'IN']) {
        expect(escapeSpecialChars(word)).toBe(`\\${word}`);
      }
      for (const value of ['or', 'Or', 'in', 'IN-7', 'ORE', 'NOTE']) {
        expect(escapeSpecialChars(value)).toBe(value);
      }
    });

    // fixtures/query-builder/build.json → QRY-020-escape-regex-shape, QRY-020-escape-facet-path
    it('escapes the first / of a value that starts and ends with / only', () => {
      expect(escapeSpecialChars('/sku/')).toBe('\\/sku/');
      expect(escapeSpecialChars('/a b/')).toBe('\\/a\\ b/');
      for (const value of ['/fiction/sci', '/a', '//', '/', 'a/b/']) {
        expect(escapeSpecialChars(value)).toBe(value);
      }
    });

    // fixtures/query-builder/build.json → QRY-020-escape-not-whitespace
    it('leaves U+FEFF and U+001C to U+001F alone', () => {
      expect(escapeSpecialChars('k\ufeffl\u001cm\u001fn')).toBe('k\ufeffl\u001cm\u001fn');
    });

    it('is exported from the package root', async () => {
      const root = await import('../../src/index');
      expect(root.escapeSpecialChars).toBe(escapeSpecialChars);
    });
  });

  describe('validateDateValue', () => {
    it('should handle Date objects', () => {
      const date = new Date('2024-01-01T00:00:00Z');
      expect(validateDateValue(date)).toBe('2024-01-01T00:00:00.000Z');
    });

    it('should handle Unix timestamps', () => {
      const result = validateDateValue(1704067200);
      expect(result).toContain('2024-01-01');
    });

    it('should handle ISO strings', () => {
      expect(validateDateValue('2024-01-01T00:00:00Z')).toBe('2024-01-01T00:00:00.000Z');
    });

    it('should handle numeric string timestamps', () => {
      const result = validateDateValue('1704067200');
      expect(result).toContain('2024-01-01');
    });

    it('should reject invalid date strings', () => {
      expect(() => validateDateValue('invalid')).toThrow(ValidationError);
    });

    it('should reject non-string non-number non-Date values', () => {
      const invalidValue = null as unknown as string;
      expect(() => validateDateValue(invalidValue)).toThrow(ValidationError);
      expect(() => validateDateValue(invalidValue)).toThrow(
        'Date must be a string, number, or Date object'
      );
    });
  });
});
