import { getRunsBucket } from './cricket.js';

export type PredictionBucket = '0-5' | '6-10' | '11+';

const BUCKET_INDEX: Record<PredictionBucket, number> = {
  '0-5': 0,
  '6-10': 1,
  '11+': 2,
};

export function scorePrediction(predicted: PredictionBucket, actualRuns: number): number {
  const actualBucket = getRunsBucket(actualRuns);
  const diff = Math.abs(BUCKET_INDEX[predicted] - BUCKET_INDEX[actualBucket]);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}
