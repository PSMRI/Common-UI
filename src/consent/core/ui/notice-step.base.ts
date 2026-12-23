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

import {
  AfterViewInit,
  ChangeDetectorRef,
  Directive,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  NgZone,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  inject,
} from '@angular/core';
import { Notice } from '../consent.models';
import { AudioElementTracker, AudioPlaybackLog, MAX_PLAY_STEP } from './audio-playback.log';
import { isRtl } from '../consent-draft';

/** BCP 47 tag for speech: 'hi' -> 'hi-IN'; tags that already have a region are kept. */
export function speechLang(code: string): string {
  return code.indexOf('-') === -1 ? code + '-IN' : code;
}

/** Notice step logic shared by both tracks: read or heard to the end (FR-003 to FR-005, research R9). */
@Directive()
export abstract class NoticeStepBase implements AfterViewInit, OnChanges, OnDestroy {
  @Input() notice!: Notice;
  @Input() text: any;
  @Output() readComplete = new EventEmitter<void>();
  @Output() audioPlayedToEnd = new EventEmitter<void>();

  @ViewChild('scrollBox') scrollBox?: ElementRef<HTMLElement>;
  @ViewChild('endMarker') endMarker?: ElementRef<HTMLElement>;

  audioFailed = false;
  speaking = false;
  // Zard's dialog container is OnPush: async updates must mark this view for checking.
  protected cdr = inject(ChangeDetectorRef);
  private zone = inject(NgZone);
  /** Absent outside the consent dialog (e.g. a step tested on its own). */
  private playbackLog = inject(AudioPlaybackLog, { optional: true });
  private player = new AudioElementTracker(this.playbackLog, 'MESSAGE');
  private utterance: SpeechSynthesisUtterance | null = null;
  private observer: IntersectionObserver | null = null;
  private reported = false;
  private lastTime = 0;
  private playedSeconds = 0;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['notice'] && !changes['notice'].firstChange) {
      this.stopNotice();
      this.player.release();
      this.reset();
      this.watchEnd();
    }
  }

  ngAfterViewInit(): void {
    this.watchEnd();
  }

  ngOnDestroy(): void {
    this.stopNotice();
    this.player.release();
    this.disconnect();
  }

  /** rtl for Urdu, Kashmiri and Sindhi notices. */
  get textDir(): 'rtl' | null {
    return this.notice && isRtl(this.notice.languageCode, this.notice.textDirection) ? 'rtl' : null;
  }

  /** The browser can read text aloud (Web Speech API). */
  get canSpeak(): boolean {
    return !!window.speechSynthesis && typeof SpeechSynthesisUtterance === 'function';
  }

  /** Reads the displayed notice aloud; hearing it to the end counts like playing notice audio. */
  playNotice(): void {
    const box = this.scrollBox?.nativeElement;
    if (!this.canSpeak || !box) {
      return;
    }
    this.stopNotice();
    const synth = window.speechSynthesis;
    const lang = speechLang(this.notice.languageCode);
    const utterance = new SpeechSynthesisUtterance(box.innerText);
    utterance.lang = lang;
    const voices = synth.getVoices();
    const voice =
      voices.find((v) => v.lang === lang) ||
      voices.find((v) => v.lang.indexOf(this.notice.languageCode) === 0);
    if (voice) {
      utterance.voice = voice;
    }
    utterance.onend = () => this.zone.run(() => this.finishSpeech(utterance, true));
    utterance.onerror = () => this.zone.run(() => this.finishSpeech(utterance, false));
    this.utterance = utterance;
    this.speaking = true;
    this.playbackLog?.start(utterance, 'MESSAGE', true);
    synth.speak(utterance);
  }

  stopNotice(): void {
    if (this.utterance) {
      this.playbackLog?.finish(this.utterance, false);
      this.utterance = null;
      this.speaking = false;
      window.speechSynthesis.cancel();
    }
  }

  private finishSpeech(utterance: SpeechSynthesisUtterance, completed: boolean): void {
    if (this.utterance !== utterance) {
      return; // stopped or replaced
    }
    this.playbackLog?.finish(utterance, completed);
    this.utterance = null;
    this.speaking = false;
    if (completed) {
      this.audioPlayedToEnd.emit();
      this.reportRead();
    }
    this.cdr.markForCheck();
  }

  onScroll(): void {
    const box = this.scrollBox?.nativeElement;
    if (box && box.scrollTop + box.clientHeight >= box.scrollHeight - 2) {
      this.reportRead();
    }
  }

  onPlay(audio: HTMLAudioElement): void {
    this.player.play(audio);
  }

  onPause(audio: HTMLAudioElement): void {
    this.player.stop(audio);
  }

  onTimeUpdate(audio: HTMLAudioElement): void {
    this.player.timeUpdate(audio);
    const step = audio.currentTime - this.lastTime;
    if (step > 0 && step <= MAX_PLAY_STEP) {
      this.playedSeconds += step;
    }
    this.lastTime = audio.currentTime;
  }

  onEnded(audio: HTMLAudioElement): void {
    this.player.stop(audio);
    if (this.playedSeconds >= audio.duration - MAX_PLAY_STEP) {
      this.audioPlayedToEnd.emit();
      this.reportRead();
    }
  }

  onAudioError(): void {
    this.player.release();
    this.audioFailed = true;
  }

  private watchEnd(): void {
    this.disconnect();
    const marker = this.endMarker?.nativeElement;
    if (!marker) {
      return;
    }
    if (typeof IntersectionObserver === 'undefined') {
      this.onScroll();
      return;
    }
    this.observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          this.reportRead();
        }
      },
      { root: this.scrollBox?.nativeElement || null }
    );
    this.observer.observe(marker);
  }

  private reportRead(): void {
    if (!this.reported) {
      this.reported = true;
      // IntersectionObserver and speech callbacks run outside Angular's zone; re-enter so Accept updates.
      this.zone.run(() => this.readComplete.emit());
    }
  }

  private reset(): void {
    this.reported = false;
    this.audioFailed = false;
    this.lastTime = 0;
    this.playedSeconds = 0;
  }

  private disconnect(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
  }
}
