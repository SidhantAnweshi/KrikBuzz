export interface ReplayableBallEvent {
  type: 'ball';
  seq: number;
}

export interface ReplayableNonBallEvent {
  type: string;
}

export type ReplayableEvent = ReplayableBallEvent | ReplayableNonBallEvent;

export type ReplayState = 'REPLAYING' | 'LIVE';

export const MAX_LIVE_BUFFER_SIZE = 500;

export function isBallEvent(event: ReplayableEvent): event is ReplayableBallEvent {
  return event.type === 'ball' && typeof (event as ReplayableBallEvent).seq === 'number';
}

export class ReplayBuffer<T extends ReplayableEvent = ReplayableEvent> {
  private _state: ReplayState = 'REPLAYING';
  private _lastSentSeq: number;
  private liveBuffer: Array<{ event: T; rawJson?: string }> = [];
  private readonly maxBufferSize: number;

  constructor(since: number, maxBufferSize = MAX_LIVE_BUFFER_SIZE) {
    this._lastSentSeq = since;
    this.maxBufferSize = maxBufferSize;
  }

  get state(): ReplayState {
    return this._state;
  }

  get lastSentSeq(): number {
    return this._lastSentSeq;
  }

  get bufferedCount(): number {
    return this.liveBuffer.length;
  }

  /**
   * Used when sending a pre-serialized JSON string to a LIVE socket.
   * Deduplicates ball events with seq <= lastSentSeq and advances lastSentSeq.
   */
  shouldSendLive(event: T): boolean {
    if (isBallEvent(event)) {
      if (event.seq <= this._lastSentSeq) {
        return false;
      }
      this._lastSentSeq = event.seq;
      return true;
    }
    return true;
  }

  /**
   * Buffers events while REPLAYING; sends immediately (with ball deduplication) while LIVE.
   */
  enqueueOrSend(event: T, sendFn: (event: T, rawJson?: string) => void, rawJson?: string): void {
    if (this._state === 'LIVE') {
      if (this.shouldSendLive(event)) {
        sendFn(event, rawJson);
      }
      return;
    }

    if (this.liveBuffer.length >= this.maxBufferSize) {
      this.liveBuffer.shift();
    }
    this.liveBuffer.push({ event, rawJson });
  }

  /**
   * Synchronously flushes DB balls, drains buffered live events in order
   * (deduplicating balls by seq > lastSentSeq; sending non-ball events after balls),
   * clears the buffer, and transitions to LIVE.
   * Returns any ball events that were actually drained from the live buffer.
   */
  completeReplay(
    dbBalls: T[],
    sendFn: (event: T, rawJson?: string) => void
  ): T[] {
    for (const ball of dbBalls) {
      if (isBallEvent(ball)) {
        if (ball.seq > this._lastSentSeq) {
          this._lastSentSeq = ball.seq;
          sendFn(ball);
        }
      }
    }

    const bufferedBalls: Array<{ event: T; rawJson?: string }> = [];
    const bufferedNonBalls: Array<{ event: T; rawJson?: string }> = [];

    for (const entry of this.liveBuffer) {
      if (isBallEvent(entry.event)) {
        bufferedBalls.push(entry);
      } else {
        bufferedNonBalls.push(entry);
      }
    }

    bufferedBalls.sort((a, b) => (a.event as ReplayableBallEvent).seq - (b.event as ReplayableBallEvent).seq);

    const drainedBalls: T[] = [];
    for (const entry of bufferedBalls) {
      const ballEvent = entry.event as ReplayableBallEvent;
      if (ballEvent.seq > this._lastSentSeq) {
        this._lastSentSeq = ballEvent.seq;
        sendFn(entry.event, entry.rawJson);
        drainedBalls.push(entry.event);
      }
    }

    for (const entry of bufferedNonBalls) {
      sendFn(entry.event, entry.rawJson);
    }

    this.liveBuffer = [];
    this._state = 'LIVE';

    return drainedBalls;
  }
}
