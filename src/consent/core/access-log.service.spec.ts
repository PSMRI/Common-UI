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

import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { environment } from 'src/environments/environment';
import { SessionStorageService } from '../../registrar/services/session-storage.service';
import {
  ACCESS_LOG_BATCH_MAX,
  ACCESS_LOG_RETRY_DELAY_MS,
  ACCESS_LOG_SEND_DELAY_MS,
  AccessLogService,
} from './access-log.service';
import { AccessLogEvent, AccessLogResult } from './access-log.models';
import { mockOk, mockSession } from './testing/consent.mock';

const URL = 'http://api/consent/v1/access-logs';
const KEY = 'amrit.consent.accessLog.4521';

describe('AccessLogService', () => {
  const env = environment as { consentManagement?: unknown };
  let original: unknown;
  let store: { [key: string]: unknown };
  let service: AccessLogService;
  let http: HttpTestingController;

  const stored = (key = KEY) => JSON.parse(localStorage.getItem(key) || '[]');
  const results = (events: AccessLogEvent[], over: Partial<AccessLogResult> = {}) =>
    mockOk(
      events.map((e) => ({ clientEventId: e.clientEventId, status: 'ACCEPTED', ...over }))
    );
  const clear = () =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('amrit.consent.accessLog.'))
      .forEach((k) => localStorage.removeItem(k));

  beforeEach(() => {
    clear();
    original = env.consentManagement;
    env.consentManagement = { enabled: true, apiBase: 'http://api/' };
    store = { ...mockSession() };
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: SessionStorageService, useValue: { getItem: (k: string) => store[k] } },
      ],
    });
    service = TestBed.inject(AccessLogService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    env.consentManagement = original;
    clear();
  });

  it('sends entries recorded close together in one call and then forgets them', fakeAsync(() => {
    service.record('VIEW', 'CASE_SHEET', '42');
    service.record('PRINT', 'CASE_SHEET', 42);
    expect(stored().length).toBe(2);
    tick(ACCESS_LOG_SEND_DELAY_MS);
    const req = http.expectOne(URL);
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.has('Idempotency-Key')).toBeFalse();
    const body = req.request.body;
    expect(body.serviceLine).toBe('MMU');
    expect(body.events.map((e: AccessLogEvent) => e.action)).toEqual(['VIEW', 'PRINT']);
    const first: AccessLogEvent = body.events[0];
    expect(first.beneficiaryRegId).toBe(42);
    expect(first.screen).toBe('CASE_SHEET');
    expect(first.decision).toBe('ALLOWED');
    expect('denialReason' in first).toBeFalse();
    expect(first.clientEventId).toMatch(/^[A-Za-z0-9-]{36}$/);
    expect(first.occurredAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(first.clientEventId).not.toBe(body.events[1].clientEventId);
    req.flush(results(body.events));
    expect(localStorage.getItem(KEY)).toBeNull();
  }));

  it('does nothing when consent management is off', fakeAsync(() => {
    env.consentManagement = { enabled: false, apiBase: 'http://api/' };
    service.record('VIEW', 'CASE_SHEET', 42);
    tick(ACCESS_LOG_SEND_DELAY_MS);
    http.expectNone(URL);
    expect(localStorage.getItem(KEY)).toBeNull();
  }));

  it('skips an unknown patient, user or service line without throwing', () => {
    const warn = spyOn(console, 'warn');
    [null, undefined, '', 'null', 0, -1, 1.5].forEach((id) =>
      service.record('VIEW', 'CASE_SHEET', id)
    );
    expect(warn).toHaveBeenCalledTimes(7);
    store = { ...mockSession(), userID: '' };
    service.record('VIEW', 'CASE_SHEET', 42);
    store = { ...mockSession(), serviceName: '' };
    service.record('VIEW', 'CASE_SHEET', 42);
    expect(warn).toHaveBeenCalledTimes(9);
    expect(stored()).toEqual([]);
  });

  it('never throws into the screen', () => {
    spyOn(console, 'error');
    spyOn(TestBed.inject(SessionStorageService), 'getItem').and.throwError('broken');
    expect(() => service.record('VIEW', 'CASE_SHEET', 42)).not.toThrow();
  });

  it('keeps entries when the call fails and sends the same ones again', fakeAsync(() => {
    service.record('EDIT', 'VITALS', 42);
    tick(ACCESS_LOG_SEND_DELAY_MS);
    const req = http.expectOne(URL);
    const sent = req.request.body.events;
    req.flush(null, { status: 503, statusText: 'Down' });
    expect(stored().length).toBe(1);
    tick(ACCESS_LOG_RETRY_DELAY_MS);
    const again = http.expectOne(URL);
    expect(again.request.body.events).toEqual(sent);
    again.flush(results(sent, { status: 'DUPLICATE' }));
    expect(localStorage.getItem(KEY)).toBeNull();
  }));

  it('keeps INTERNAL_ERROR and clock-ahead entries, drops ones that can never be stored', fakeAsync(() => {
    spyOn(console, 'error');
    for (let i = 0; i < 4; i++) {
      service.record('EDIT', 'VITALS', 42 + i);
    }
    tick(ACCESS_LOG_SEND_DELAY_MS);
    const req = http.expectOne(URL);
    const events: AccessLogEvent[] = req.request.body.events;
    const rejected = (i: number, errorCode: string, field?: string) => ({
      clientEventId: events[i].clientEventId,
      status: 'REJECTED',
      errorCode,
      details: field ? [{ field, message: 'bad' }] : null,
    });
    req.flush(
      mockOk([
        rejected(0, 'INTERNAL_ERROR'),
        rejected(1, 'VALIDATION_FAILED', 'occurredAt'),
        rejected(2, 'VALIDATION_FAILED', 'screen'),
        rejected(3, 'STATE_CONFLICT'),
      ])
    );
    expect(stored().map((q: any) => q.event.beneficiaryRegId)).toEqual([42, 43]);
    tick(ACCESS_LOG_RETRY_DELAY_MS - 1);
    http.expectNone(URL);
    tick(1);
    const again = http.expectOne(URL);
    again.flush(results(again.request.body.events));
  }));

  it('keeps an entry recorded while a call is running', fakeAsync(() => {
    service.record('VIEW', 'PATIENT_WORKAREA', 42);
    tick(ACCESS_LOG_SEND_DELAY_MS);
    const req = http.expectOne(URL);
    service.record('EDIT', 'PATIENT_WORKAREA', 42);
    tick(ACCESS_LOG_SEND_DELAY_MS);
    http.expectNone(URL);
    req.flush(results(req.request.body.events));
    expect(stored().length).toBe(1);
    tick(ACCESS_LOG_SEND_DELAY_MS);
    const next = http.expectOne(URL);
    expect(next.request.body.events[0].action).toBe('EDIT');
    next.flush(results(next.request.body.events));
  }));

  it('sends only the entries of the logged-in user', fakeAsync(() => {
    service.record('VIEW', 'CASE_SHEET', 42);
    store = {};
    tick(ACCESS_LOG_SEND_DELAY_MS);
    http.expectNone(URL);
    store = { ...mockSession(), userID: '99' };
    service.record('VIEW', 'CASE_SHEET', 77);
    tick(ACCESS_LOG_SEND_DELAY_MS);
    const req = http.expectOne(URL);
    expect(req.request.body.events.map((e: AccessLogEvent) => e.beneficiaryRegId)).toEqual([77]);
    req.flush(results(req.request.body.events));
    expect(stored().length).toBe(1);
    expect(localStorage.getItem('amrit.consent.accessLog.99')).toBeNull();
  }));

  it('sends at most 500 entries, of one service line, per call', fakeAsync(() => {
    const queue = Array.from({ length: ACCESS_LOG_BATCH_MAX + 1 }, (_, i) => ({
      serviceLine: 'MMU',
      event: { clientEventId: `event-${i}` },
    }));
    localStorage.setItem(
      KEY,
      JSON.stringify([...queue, { serviceLine: 'TM', event: { clientEventId: 'event-tm' } }])
    );
    service.flush();
    [ACCESS_LOG_BATCH_MAX, 1, 1].forEach((size, i) => {
      const req = http.expectOne(URL);
      expect(req.request.body.events.length).toBe(size);
      expect(req.request.body.serviceLine).toBe(i === 2 ? 'TM' : 'MMU');
      req.flush(results(req.request.body.events));
      tick(ACCESS_LOG_SEND_DELAY_MS);
    });
    expect(localStorage.getItem(KEY)).toBeNull();
  }));

  it('still sends when the browser refuses localStorage', fakeAsync(() => {
    spyOn(Storage.prototype, 'setItem').and.throwError('QuotaExceededError');
    service.record('VIEW', 'CASE_SHEET', 42);
    service.record('PRINT', 'CASE_SHEET', 42);
    tick(ACCESS_LOG_SEND_DELAY_MS);
    const req = http.expectOne(URL);
    expect(req.request.body.events.length).toBe(2);
    req.flush(results(req.request.body.events));
    tick(ACCESS_LOG_RETRY_DELAY_MS);
    http.expectNone(URL);
  }));

  it('survives a damaged queue', fakeAsync(() => {
    localStorage.setItem(KEY, '{not json');
    service.record('VIEW', 'CASE_SHEET', 42);
    tick(ACCESS_LOG_SEND_DELAY_MS);
    const req = http.expectOne(URL);
    expect(req.request.body.events.length).toBe(1);
    req.flush(results(req.request.body.events));
  }));
});
