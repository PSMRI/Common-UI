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

import { Injectable } from '@angular/core';
import { AudioPlayback, AudioPlaybackType } from '../consent.models';

/** Largest gap (s) between two timeupdate events still counted as listening, not seeking. */
export const MAX_PLAY_STEP = 1.5;

interface OpenPlayback {
  audioType: AudioPlaybackType;
  startedAt: Date;
  playedSeconds: number;
  /** Browser voice: no timeupdate events, so the time played is the time it ran. */
  wallClock: boolean;
}

function round1(seconds: number): number {
  return Math.round(seconds * 10) / 10;
}

/**
 * Each time the consent message or declaration audio played in one dialog, sent with the save.
 * Provided by the consent dialog; its notice and proof steps write to it.
 */
@Injectable()
export class AudioPlaybackLog {
  private finished: AudioPlayback[] = [];
  /** Keyed by what plays: the audio element or the speech utterance. */
  private open = new Map<object, OpenPlayback>();

  start(source: object, audioType: AudioPlaybackType, wallClock = false, now = new Date()): void {
    if (!this.open.has(source)) {
      this.open.set(source, { audioType, startedAt: now, playedSeconds: 0, wallClock });
    }
  }

  /** Adds listened seconds to the open playback of an audio element. */
  progress(source: object, seconds: number): void {
    const playback = this.open.get(source);
    if (playback && seconds > 0) {
      playback.playedSeconds += seconds;
    }
  }

  finish(source: object, playedToEnd: boolean, now = new Date()): void {
    const playback = this.open.get(source);
    if (playback) {
      this.open.delete(source);
      this.finished.push(this.close(playback, playedToEnd, now));
    }
  }

  /** Ends open playbacks (of one type) whose player went away without a pause event. */
  finishAll(audioType?: AudioPlaybackType, now = new Date()): void {
    Array.from(this.open.keys()).forEach(source => {
      const playback = this.open.get(source) as OpenPlayback;
      if (!audioType || playback.audioType === audioType) {
        this.finish(source, false, now);
      }
    });
  }

  /** Every playback in start order; one still playing is reported as ending now, not to the end. */
  playbacks(now = new Date()): AudioPlayback[] {
    const stillOpen = Array.from(this.open.values()).map(p => this.close(p, false, now));
    return this.finished
      .concat(stillOpen)
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  }

  /** A new notice (first load or language change) starts a new log. */
  reset(): void {
    this.finished = [];
    this.open.clear();
  }

  private close(playback: OpenPlayback, playedToEnd: boolean, now: Date): AudioPlayback {
    const elapsed = Math.max(0, (now.getTime() - playback.startedAt.getTime()) / 1000);
    return {
      audioType: playback.audioType,
      startedAt: playback.startedAt.toISOString(),
      endedAt: now.toISOString(),
      playedSeconds: round1(playback.wallClock ? elapsed : playback.playedSeconds),
      playedToEnd,
    };
  }
}

/** Writes one <audio> element's plays to the log: play, timeupdate, then pause or ended. */
export class AudioElementTracker {
  private lastTime = 0;

  constructor(
    private log: AudioPlaybackLog | null,
    private audioType: AudioPlaybackType
  ) {}

  play(audio: HTMLAudioElement): void {
    this.lastTime = audio.currentTime;
    this.log?.start(audio, this.audioType);
  }

  timeUpdate(audio: HTMLAudioElement): void {
    const step = audio.currentTime - this.lastTime;
    if (step > 0 && step <= MAX_PLAY_STEP) {
      this.log?.progress(audio, step);
    }
    this.lastTime = audio.currentTime;
  }

  /** On pause and on ended; the browser fires pause before ended when the audio reaches its end. */
  stop(audio: HTMLAudioElement): void {
    this.log?.finish(audio, audio.ended);
  }

  /** The player is going away: close its open playback. */
  release(): void {
    this.log?.finishAll(this.audioType);
  }
}
