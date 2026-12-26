import { describe, expect, it } from 'vitest';
import { checkLayer1Moderation } from './moderation.js';

describe('checkLayer1Moderation', () => {
  it('blocks explicit profanity, slurs, and violent threats', () => {
    expect(checkLayer1Moderation('You are a fucking idiot')).toMatchObject({
      allowed: false,
      layer: 'regex',
    });
    expect(checkLayer1Moderation('Go kill yourself loser')).toMatchObject({
      allowed: false,
      layer: 'regex',
    });
    expect(checkLayer1Moderation('I will k1ll you after this match')).toMatchObject({
      allowed: false,
      layer: 'regex',
    });
  });

  it('allows clean spirited cricket banter', () => {
    expect(checkLayer1Moderation('What a terrible shot!')).toBeNull();
    expect(checkLayer1Moderation('RCB choked again')).toBeNull();
    expect(checkLayer1Moderation('Bumrah is destroying them right now!')).toBeNull();
  });
});
