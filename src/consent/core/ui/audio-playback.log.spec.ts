/*
 * AMRIT – Accessible Medical Records via Integrated Technology
 * Integrated EHR (Electronic Health Records) Solution
 *
 * Copyright (C) "Piramal Swasthya Management and Research Institute"
 *
 * This file is part of AMRIT.
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see https://www.gnu.org/licenses/.
 */

import { AudioElementTracker, AudioPlaybackLog } from './audio-playback.log';

const at = (s: string) => new Date(`2026-12-22T10:${s}Z`);

/** Enough of an <audio> element for the tracker. */
function fakeAudio(): HTMLAudioElement {
  return { currentTime: 0, ended: false } as unknown as HTMLAudioElement;
}

describe('AudioPlaybackLog', () => {
  let log: AudioPlaybackLog;

  beforeEach(() => (log = new AudioPlaybackLog()));

  it('records a finished playback with its times and listened seconds', () => {
    const source = {};
    log.start(source, 'MESSAGE', false, at('01:10'));
    log.progress(source, 30);
    log.progress(source, 25);
    log.finish(source, true, at('02:05'));
    expect(log.playbacks()).toEqual([
      {
        audioType: 'MESSAGE',
        startedAt: '2026-12-22T10:01:10.000Z',
        endedAt: '2026-12-22T10:02:05.000Z',
        playedSeconds: 55,
        playedToEnd: true,
      },
    ]);
  });

  it('times the browser voice by the clock and lists plays in start order', () => {
    const voice = {};
    const message = {};
    log.start(voice, 'DECLARATION', true, at('03:00'));
    log.finish(voice, true, at('03:17.500'));
    log.start(message, 'MESSAGE', false, at('02:30'));
    log.progress(message, 11.04);
    log.finish(message, false, at('02:41'));
    const list = log.playbacks();
    expect(list.map(p => p.audioType)).toEqual(['MESSAGE', 'DECLARATION']);
    expect(list[0].playedSeconds).toBe(11);
    expect(list[1].playedSeconds).toBe(17.5);
  });

  it('reports a playback still running as ending now, not to the end, and keeps it open', () => {
    const source = {};
    log.start(source, 'MESSAGE', true, at('01:00'));
    const [open] = log.playbacks(at('01:20'));
    expect(open.endedAt).toBe('2026-12-22T10:01:20.000Z');
    expect(open.playedSeconds).toBe(20);
    expect(open.playedToEnd).toBeFalse();
    log.finish(source, true, at('01:30'));
    expect(log.playbacks().length).toBe(1);
    expect(log.playbacks()[0].playedToEnd).toBeTrue();
  });

  it('ignores a second start of an open playback and a finish without a start', () => {
    const source = {};
    log.start(source, 'MESSAGE', false, at('01:00'));
    log.start(source, 'MESSAGE', false, at('01:05'));
    log.finish({}, true);
    expect(log.playbacks(at('01:10'))[0].startedAt).toBe('2026-12-22T10:01:00.000Z');
  });

  it('finishAll closes only the given type; reset clears everything', () => {
    log.start({}, 'MESSAGE', true, at('01:00'));
    log.start({}, 'DECLARATION', true, at('01:00'));
    log.finishAll('DECLARATION', at('01:05'));
    log.finishAll(undefined, at('01:09'));
    const list = log.playbacks(at('01:30'));
    expect(list.find(p => p.audioType === 'DECLARATION')!.endedAt).toBe('2026-12-22T10:01:05.000Z');
    expect(list.find(p => p.audioType === 'MESSAGE')!.endedAt).toBe('2026-12-22T10:01:09.000Z');
    log.reset();
    expect(log.playbacks()).toEqual([]);
  });
});

describe('AudioElementTracker', () => {
  let log: AudioPlaybackLog;
  let tracker: AudioElementTracker;
  let audio: HTMLAudioElement & { currentTime: number; ended: boolean };

  beforeEach(() => {
    log = new AudioPlaybackLog();
    tracker = new AudioElementTracker(log, 'MESSAGE');
    audio = fakeAudio() as HTMLAudioElement & { currentTime: number; ended: boolean };
  });

  function playTo(seconds: number): void {
    while (audio.currentTime < seconds) {
      audio.currentTime = Math.min(seconds, audio.currentTime + 0.25);
      tracker.timeUpdate(audio);
    }
  }

  it('counts listened time, skips seeks, and marks a play that reached the end', () => {
    tracker.play(audio);
    playTo(4);
    audio.currentTime = 20; // seek forward: not listened
    tracker.timeUpdate(audio);
    playTo(22);
    audio.ended = true;
    tracker.stop(audio); // pause fires before ended
    tracker.stop(audio); // ended: already closed
    const [p] = log.playbacks();
    expect(p.playedSeconds).toBe(6);
    expect(p.playedToEnd).toBeTrue();
  });

  it('starts a new playback after a pause', () => {
    tracker.play(audio);
    playTo(3);
    tracker.stop(audio);
    tracker.play(audio);
    playTo(5);
    tracker.stop(audio);
    expect(log.playbacks().map(p => [p.playedSeconds, p.playedToEnd])).toEqual([
      [3, false],
      [2, false],
    ]);
  });

  it('release closes a playback whose player went away', () => {
    tracker.play(audio);
    playTo(2);
    tracker.release();
    expect(log.playbacks()[0].playedToEnd).toBeFalse();
  });

  it('does nothing without a log', () => {
    const lone = new AudioElementTracker(null, 'MESSAGE');
    expect(() => {
      lone.play(audio);
      lone.timeUpdate(audio);
      lone.stop(audio);
      lone.release();
    }).not.toThrow();
  });
});
