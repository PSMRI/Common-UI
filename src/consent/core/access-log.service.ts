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

import { Injectable, Injector, NgZone } from '@angular/core';
import {
  AccessAction,
  AccessLogEvent,
  AccessLogResult,
  AccessScreen,
} from './access-log.models';
import { ConsentApiService } from './consent-api.service';
import { ConsentContextService } from './consent-context.service';
import { isConsentFeatureEnabled } from './consent-feature';
import { uuidV4 } from './evidence.util';

/** Most entries one API 27 call takes. */
export const ACCESS_LOG_BATCH_MAX = 500;
/** Entries recorded close together go in one call. */
export const ACCESS_LOG_SEND_DELAY_MS = 2000;
/** Wait before sending again what the server did not take. */
export const ACCESS_LOG_RETRY_DELAY_MS = 60000;

const STORAGE_PREFIX = 'amrit.consent.accessLog.';

interface QueuedEvent {
  serviceLine: string;
  event: AccessLogEvent;
}

/**
 * Data-access log (API 27): who viewed, edited or printed which patient record.
 *
 * Entries wait in localStorage until the server answers for them, so a reload, logout or network
 * failure does not lose them. The server takes the user from the login token, so each user has
 * their own queue and it is sent only while that user is logged in. Nothing here ever throws or
 * shows a message: logging must not disturb care.
 */
@Injectable({ providedIn: 'root' })
export class AccessLogService {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sending = false;
  /** Used only when the browser refuses localStorage. */
  private readonly memory: { [key: string]: QueuedEvent[] } = {};

  // The API client is looked up when sending, so screens can use this service without HttpClient.
  constructor(
    private injector: Injector,
    private context: ConsentContextService,
    private zone: NgZone
  ) {}

  /** Records an allowed access. Does nothing when consent management is off. */
  record(action: AccessAction, screen: AccessScreen, beneficiaryRegId: unknown): void {
    try {
      this.enqueue(action, screen, beneficiaryRegId);
    } catch (err) {
      console.error('Data-access log: entry not recorded', err);
    }
  }

  private enqueue(action: AccessAction, screen: AccessScreen, beneficiaryRegId: unknown): void {
    if (!isConsentFeatureEnabled()) {
      return;
    }
    const regId = Number(beneficiaryRegId);
    const key = this.storageKey();
    const serviceLine = this.context.serviceLineCode();
    if (!Number.isInteger(regId) || regId <= 0 || key === null || serviceLine === null) {
      console.warn(`Data-access log: ${action} ${screen} not recorded, session data is missing`);
      return;
    }
    const event: AccessLogEvent = {
      clientEventId: uuidV4(),
      beneficiaryRegId: regId,
      screen,
      action,
      decision: 'ALLOWED',
      occurredAt: new Date().toISOString(),
    };
    this.write(key, [...this.read(key), { serviceLine, event }]);
    this.schedule(ACCESS_LOG_SEND_DELAY_MS);
  }

  /** Sends the logged-in user's waiting entries, one batch at a time. */
  flush(): void {
    const key = this.storageKey();
    if (this.sending || key === null || !isConsentFeatureEnabled()) {
      return;
    }
    const queue = this.read(key);
    if (queue.length === 0) {
      return;
    }
    // One call carries one service line.
    const serviceLine = queue[0].serviceLine;
    const events = queue
      .filter((q) => q.serviceLine === serviceLine)
      .slice(0, ACCESS_LOG_BATCH_MAX)
      .map((q) => q.event);
    this.sending = true;
    this.injector
      .get(ConsentApiService)
      .logAccess({ serviceLine, events })
      .subscribe({
        next: (results) => {
          this.sending = false;
          const kept = this.settle(key, events, results || []);
          if (this.read(key).length > 0) {
            this.schedule(kept ? ACCESS_LOG_RETRY_DELAY_MS : ACCESS_LOG_SEND_DELAY_MS);
          }
        },
        error: () => {
          this.sending = false;
          this.schedule(ACCESS_LOG_RETRY_DELAY_MS);
        },
      });
  }

  /** Removes the entries the server is done with; true when some of the batch must be sent again. */
  private settle(key: string, sent: AccessLogEvent[], results: AccessLogResult[]): boolean {
    const done = new Set<string>();
    results.forEach((result) => {
      if (this.isDone(result)) {
        done.add(result.clientEventId);
      }
    });
    // Read again: more entries may have been recorded while the call was running.
    this.write(
      key,
      this.read(key).filter((q) => !done.has(q.event.clientEventId))
    );
    return sent.some((event) => !done.has(event.clientEventId));
  }

  private isDone(result: AccessLogResult): boolean {
    if (result.status === 'ACCEPTED' || result.status === 'DUPLICATE') {
      return true;
    }
    if (result.errorCode === 'STATE_CONFLICT') {
      return true;
    }
    if (result.errorCode === 'VALIDATION_FAILED') {
      const fields = (result.details || []).map((d) => d.field);
      // A device clock running fast: the same entry is accepted once server time catches up.
      if (fields.length > 0 && fields.every((f) => f === 'occurredAt')) {
        return false;
      }
      // Sending it again unchanged can never succeed and would block the queue.
      console.error('Data-access log: entry rejected', fields);
      return true;
    }
    return false;
  }

  private schedule(delay: number): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    // Outside Angular, so a waiting timer does not cause change detection.
    this.zone.runOutsideAngular(() => {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.flush();
      }, delay);
    });
  }

  private storageKey(): string | null {
    const userId = this.context.context().capturedBy;
    return userId === null ? null : STORAGE_PREFIX + userId;
  }

  private read(key: string): QueuedEvent[] {
    const waiting = this.memory[key] || [];
    try {
      const stored = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(stored) ? [...stored, ...waiting] : waiting;
    } catch {
      return waiting;
    }
  }

  private write(key: string, queue: QueuedEvent[]): void {
    try {
      if (queue.length === 0) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify(queue));
      }
      delete this.memory[key];
    } catch {
      // Storage is full or blocked: keep in memory what localStorage does not already hold.
      let stored: QueuedEvent[] = [];
      try {
        const parsed = JSON.parse(localStorage.getItem(key) || '[]');
        stored = Array.isArray(parsed) ? parsed : [];
      } catch {
        stored = [];
      }
      const storedIds = new Set(stored.map((q) => q.event.clientEventId));
      this.memory[key] = queue.filter((q) => !storedIds.has(q.event.clientEventId));
    }
  }
}
