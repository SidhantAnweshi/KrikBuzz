import { describe, expect, it } from 'vitest';
import { scorePrediction, type PredictionBucket } from './predictions.js';

describe('scorePrediction', () => {
  const cases: Array<{ predicted: PredictionBucket; actualRuns: number; expected: number }> = [
    // Actual bucket: 0-5
    { predicted: '0-5', actualRuns: 0, expected: 10 },
    { predicted: '6-10', actualRuns: 5, expected: 3 },
    { predicted: '11+', actualRuns: 4, expected: 0 },
    // Actual bucket: 6-10
    { predicted: '0-5', actualRuns: 6, expected: 3 },
    { predicted: '6-10', actualRuns: 8, expected: 10 },
    { predicted: '11+', actualRuns: 10, expected: 3 },
    // Actual bucket: 11+
    { predicted: '0-5', actualRuns: 11, expected: 0 },
    { predicted: '6-10', actualRuns: 15, expected: 3 },
    { predicted: '11+', actualRuns: 24, expected: 10 },
  ];

  for (const { predicted, actualRuns, expected } of cases) {
    it(`scores predicted="${predicted}" with actualRuns=${actualRuns} as ${expected}`, () => {
      expect(scorePrediction(predicted, actualRuns)).toBe(expected);
    });
  }
});
