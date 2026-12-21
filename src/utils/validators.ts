/**
 * Validation utilities
 */

import { ValidationError } from '../types/index.js';

/**
 * Validates that a value is a non-empty string.
 * @param value - The value to validate.
 * @param fieldName - The field name used in the error message.
 * @returns The validated string value.
 * @throws {ValidationError} When `value` is not a string or is blank.
 */
export const validateNonEmptyString = (value: unknown, fieldName: string): string => {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ValidationError(`${fieldName} must be a non-empty string`, fieldName);
  }
  return value;
};

/**
 * Validates that a value is a positive finite number (greater than zero).
 * @param value - The value to validate.
 * @param fieldName - The field name used in the error message.
 * @returns The validated number.
 * @throws {ValidationError} When `value` is not a positive finite number.
 */
export const validatePositiveNumber = (value: unknown, fieldName: string): number => {
  if (typeof value !== 'number' || value <= 0 || !Number.isFinite(value)) {
    throw new ValidationError(`${fieldName} must be a positive number`, fieldName);
  }
  return value;
};

/**
 * Validates that a value is a non-negative finite number (zero or greater).
 * @param value - The value to validate.
 * @param fieldName - The field name used in the error message.
 * @returns The validated number.
 * @throws {ValidationError} When `value` is not a non-negative finite number.
 */
export const validateNonNegativeNumber = (value: unknown, fieldName: string): number => {
  if (typeof value !== 'number' || value < 0 || !Number.isFinite(value)) {
    throw new ValidationError(`${fieldName} must be a non-negative number`, fieldName);
  }
  return value;
};

/**
 * Validates a search `limit` value (must be a positive number).
 *
 * There is deliberately no upper bound here: the engine clamps `limit` to its
 * configured maximum (`SEARCHCRAFT_MAX_RESULT_LIMIT`, 200 by default) rather
 * than rejecting the request, and operators can raise that ceiling. Rejecting
 * client-side would break valid requests against a reconfigured instance.
 * @param limit - The limit value to validate.
 * @returns The validated limit.
 * @throws {ValidationError} When `limit` is not a positive number.
 */
export const validateLimit = (limit: number): number => {
  validatePositiveNumber(limit, 'limit');
  return limit;
};

/**
 * Validates a search `offset` value (must be a non-negative number).
 * @param offset - The offset value to validate.
 * @returns The validated offset.
 * @throws {ValidationError} When `offset` is negative or not a finite number.
 */
export const validateOffset = (offset: number): number => {
  return validateNonNegativeNumber(offset, 'offset');
};

/** Characters {@link escapeSpecialChars} escapes anywhere, and a leading `-`. */
const SPECIAL_CHARS = /[+,^`:{}"[\]()~!\\*<>'\p{White_Space}]|^-/gu;

/** Values the query parser reads as operators unless escaped. */
const OPERATOR_WORDS: ReadonlySet<string> = new Set(['AND', 'OR', 'NOT', 'IN']);

/**
 * Escapes the query language's reserved characters so a value is matched
 * literally. Each of these gets a backslash in front:
 *
 * - `+`, `,`, `^`, the backtick, `:`, `{`, `}`, `"`, `[`, `]`, `(`, `)`, `~`,
 *   `!`, `\` and `*`;
 * - `<`, `>` and `'`: the parser reads `field:>v` and `field:<v` as open
 *   ranges and an unescaped `'` as the start of a quoted phrase;
 * - every whitespace character (the Unicode `White_Space` property: space,
 *   tab, line feed, no-break space and the other Unicode spaces), because any
 *   of them ends a term;
 * - a `-` at the start of the value, which would otherwise be a 400. A `-`
 *   later in the value is already literal and is left alone;
 * - the first character of a value that is exactly `AND`, `OR`, `NOT` or `IN`
 *   (the parser's operators, in capitals), and of a value of three or more
 *   characters that starts and ends with `/` (a regular expression, which the
 *   engine refuses). Both would otherwise be a 400. Any other `/` is left
 *   alone, so facet paths such as `/fiction/sci` still work.
 *
 * Nothing else is escaped: the parser keeps a backslash in front of a
 * character it does not treat as special, so escaping more would change the
 * term. Use it for values from user input that go into a clause's `ctx` or a
 * query builder step; the builder does not escape for you.
 *
 * For the operator words and the `/…/` shape, the backslash stays in the
 * term, as it does for `<` and `>`; a `text` field's tokenizer drops it, so
 * the value matches as itself. On a `facet` field, a value that starts and
 * ends with `/` is a 400 either way.
 * @param value - The raw value to escape.
 * @returns The escaped string, safe to use as a literal in a Searchcraft query.
 * @example
 * exact().field('title', escapeSpecialChars('C++ (2nd ed.)')).build();
 * // { exact: { ctx: 'title:C\\+\\+\\ \\(2nd\\ ed.\\)' } }
 */
export const escapeSpecialChars = (value: string): string => {
  const escaped = value.replace(SPECIAL_CHARS, '\\$&');
  const regexShape = value.length >= 3 && value.startsWith('/') && value.endsWith('/');
  return OPERATOR_WORDS.has(value) || regexShape ? `\\${escaped}` : escaped;
};

/**
 * Validates and formats a date value for use in Searchcraft queries.
 * Accepts a `Date` object, a Unix timestamp (number of seconds), or an ISO 8601 / RFC 3339 string.
 * @param value - The date to validate and format.
 * @returns The date as an ISO 8601 string.
 * @throws {ValidationError} When `value` is a string that cannot be parsed as a date or timestamp.
 * @throws {ValidationError} When `value` is not a string, number, or Date.
 */
export const validateDateValue = (value: string | number | Date): string => {
  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value === 'number') {
    // Unix timestamp
    return new Date(value * 1000).toISOString();
  }

  if (typeof value === 'string') {
    // Validate RFC3339 format or Unix timestamp
    const timestamp = Number(value);
    if (!Number.isNaN(timestamp)) {
      return new Date(timestamp * 1000).toISOString();
    }

    // Try to parse as ISO string
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new ValidationError('Invalid date format. Use RFC3339 or Unix timestamp', 'date');
    }
    return date.toISOString();
  }

  throw new ValidationError('Date must be a string, number, or Date object', 'date');
};
