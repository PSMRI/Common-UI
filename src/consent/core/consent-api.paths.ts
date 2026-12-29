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

// Consent-API paths, appended to consentApiBase() (research R5).
// Appends the project, so the service returns that project's own notice (feature 003).
const withProject = (projectId?: number | null) =>
  projectId === null || projectId === undefined ? '' : `&projectId=${projectId}`;
// The service line, so the service returns the purposes Admin mapped to it (feature 013).
const withServiceLine = (serviceLine?: string | null) =>
  serviceLine ? `&serviceLine=${encodeURIComponent(serviceLine)}` : '';

export const CONSENT_PATHS = {
  noticeLanguages: (context: string, projectId?: number | null) =>
    `/consent/v1/notices/active/languages?context=${encodeURIComponent(
      context
    )}${withProject(projectId)}`,
  activeNotice: (
    context: string,
    lang: string,
    projectId?: number | null,
    serviceLine?: string | null
  ) =>
    `/consent/v1/notices/active?context=${encodeURIComponent(
      context
    )}&lang=${encodeURIComponent(lang)}${withProject(projectId)}${withServiceLine(serviceLine)}`,
  consents: '/consent/v1/consents',
  evidence: '/consent/v1/evidence',
  evidenceFile: (evidenceId: string) =>
    `/consent/v1/evidence/${encodeURIComponent(evidenceId)}`,
  otpChallenges: '/consent/v1/otp/challenges',
  otpVerify: (challengeId: string) =>
    `/consent/v1/otp/challenges/${encodeURIComponent(challengeId)}/verify`,
  principalConsents: (benRegId: number) =>
    `/consent/v1/principals/${benRegId}/consents`,
  /** context: REGISTRATION (the server default) or REVISIT. */
  pendingActions: (benRegId: number, context?: string, serviceLine?: string | null) => {
    const query = `${context ? `&context=${encodeURIComponent(context)}` : ''}${withServiceLine(
      serviceLine
    )}`;
    return `/consent/v1/principals/${benRegId}/pending-actions${query ? `?${query.slice(1)}` : ''}`;
  },
  pendingActionsBatch: '/consent/v1/principals/pending-actions/batch',
  /** The batch path with the caller's service line (feature 013). */
  pendingActionsBatchFor: (serviceLine?: string | null) =>
    `/consent/v1/principals/pending-actions/batch${
      serviceLine ? `?serviceLine=${encodeURIComponent(serviceLine)}` : ''
    }`,
  preferences: (benRegId: number) =>
    `/consent/v1/principals/${benRegId}/preferences`,
  withdrawals: (benRegId: number) =>
    `/consent/v1/principals/${benRegId}/withdrawals`,
  accessGrants: (benRegId: number) =>
    `/consent/v1/principals/${benRegId}/access-grants?status=ACTIVE,PENDING`,
  requestAccess: '/consent/v1/access-grants',
  approveAccess: (grantId: string) =>
    `/consent/v1/access-grants/${encodeURIComponent(grantId)}/approve`,
  revokeAccess: (grantId: string) =>
    `/consent/v1/access-grants/${encodeURIComponent(grantId)}/revoke`,
  /** API 27: data-access log (feature 022). */
  accessLogs: '/consent/v1/access-logs',
};
