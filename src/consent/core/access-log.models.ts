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

// Data-access log, API 27 (Consent-API feature 022).
export type AccessAction = 'VIEW' | 'EDIT' | 'PRINT';
export type AccessDecision = 'ALLOWED' | 'DENIED';

/** Screen codes in the access log. Reports group by these, so never rename one. */
export type AccessScreen =
  | 'PATIENT_WORKAREA'
  | 'LAB_WORKAREA'
  | 'CASE_SHEET'
  | 'VITALS'
  | 'HISTORY'
  | 'EXAMINATION'
  | 'ANC'
  | 'PNC'
  | 'NCD_SCREENING'
  | 'REGISTRATION'
  | 'PHARMACIST_WORKLIST';

export interface AccessLogEvent {
  clientEventId: string;
  beneficiaryRegId: number;
  screen: AccessScreen;
  action: AccessAction;
  purposeCode?: string;
  decision: AccessDecision;
  /** Only, and always, when the decision is DENIED. */
  denialReason?: string;
  /** ISO 8601 UTC. */
  occurredAt: string;
}

export interface AccessLogRequest {
  serviceLine: string;
  events: AccessLogEvent[];
}

/** One per entry, in the order sent. */
export interface AccessLogResult {
  clientEventId: string;
  status: 'ACCEPTED' | 'DUPLICATE' | 'REJECTED';
  serverReceivedAt?: string | null;
  serverSeq?: number | null;
  errorCode?: string | null;
  message?: string | null;
  details?: { field: string; message: string }[] | null;
}
