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

// Consent management public API for consuming services (contracts/ui-components.md).
export * from './core/consent.models';
export { isConsentFeatureEnabled } from './core/consent-feature';
export { consentRefusalFrom } from './core/consent-refusal';
export { ConsentApiService } from './core/consent-api.service';
// Data-access log (Consent-API feature 022).
export * from './core/access-log.models';
export { AccessLogService } from './core/access-log.service';
export { ConsentDialogService } from './consent-dialog.service';
// Feature 003: consent for patients who are already registered.
export {
  RevisitConsentService,
  RevisitConsentResult,
  RevisitPatient,
  ConsentFlag,
  eventTypeFor,
  flagFor,
  withdrawalOf,
} from './revisit-consent.service';
export { ConsentDialogComponent } from './consent-dialog/consent-dialog.component';
// Feature 002: per-project consent configuration.
export * from './core/consent-config.models';
export { NOT_CONFIGURED_CONTEXT } from './core/consent-config';
export { forRegisteredPatient } from './core/consent-draft';
export { ConsentConfigService } from './core/consent-config.service';
// AMM-2522: preference centre, opened from the "Consent" button in the patient header.
export { ConsentButtonComponent } from './consent-button/consent-button.component';
export { PreferenceCentreComponent } from './preference-centre/preference-centre.component';
export { PreferenceCentreOptions, PreferenceCentreResult } from './core/ui/preference-centre.base';
