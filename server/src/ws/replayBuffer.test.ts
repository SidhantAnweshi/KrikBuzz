import { describe, expect, it } from 'vitest';
import { ReplayBuffer, type ReplayableEvent } from './replayBuffer.js';

function ball(seq: number): ReplayableEvent {
  return { type: 'ball', seq };
}

describe('ReplayBuffer', () => {
  it('replays DB balls and then streams subsequent live balls in strict order', () => {
    const buffer = new ReplayBuffer(10);
    const sent: ReplayableEvent[] = [];
    const sendFn = (ev: ReplayableEvent) => sent.push(ev);

    expect(buffer.state).toBe('REPLAYING');

    buffer.completeReplay([ball(11), ball(12)], sendFn);
    expect(buffer.state).toBe('LIVE');
    expect(buffer.lastSentSeq).toBe(12);

    buffer.enqueueOrSend(ball(13), sendFn);
    expect(buffer.lastSentSeq).toBe(13);
    expect(sent).toEqual([ball(11), ball(12), ball(13)]);
  });

  it('deduplicates overlapping live events buffered during DB replay without gaps or dupes', () => {
    const buffer = new ReplayBuffer(10);
    const sent: ReplayableEvent[] = [];
    const sendFn = (ev: ReplayableEvent) => sent.push(ev);

    // Live events arrive while the DB query is in flight
    buffer.enqueueOrSend(ball(12), sendFn);
    buffer.enqueueOrSend(ball(13), sendFn);
    expect(sent).toHaveLength(0);
    expect(buffer.bufferedCount).toBe(2);

    // DB returns [11, 12] — ball 12 overlaps with the live buffer
    const drained = buffer.completeReplay([ball(11), ball(12)], sendFn);
    expect(drained).toEqual([ball(13)]);
    expect(buffer.bufferedCount).toBe(0);
    expect(buffer.state).toBe('LIVE');
    expect(buffer.lastSentSeq).toBe(13);
    expect(sent).toEqual([ball(11), ball(12), ball(13)]);

    // Duplicate ball 13 arriving while LIVE must be suppressed by shouldSendLive / enqueueOrSend
    expect(buffer.shouldSendLive(ball(13))).toBe(false);
    buffer.enqueueOrSend(ball(14), sendFn);
    expect(sent).toEqual([ball(11), ball(12), ball(13), ball(14)]);
    expect(buffer.lastSentSeq).toBe(14);
  });

  it('delivers non-ball events after replayed balls without corrupting lastSentSeq', () => {
    const buffer = new ReplayBuffer(10);
    const sent: ReplayableEvent[] = [];
    const sendFn = (ev: ReplayableEvent) => sent.push(ev);

    const chatEvent: ReplayableEvent = { type: 'chat', text: 'What a shot!' };
    buffer.enqueueOrSend(chatEvent, sendFn);
    buffer.enqueueOrSend(ball(12), sendFn);

    buffer.completeReplay([ball(11)], sendFn);

    expect(sent).toEqual([ball(11), ball(12), chatEvent]);
    expect(buffer.lastSentSeq).toBe(12);
    expect(buffer.state).toBe('LIVE');
  });
});
