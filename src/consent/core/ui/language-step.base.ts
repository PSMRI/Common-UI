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

import { Directive, EventEmitter, Input, OnInit, Output, inject, ChangeDetectorRef } from '@angular/core';
import { ConsentApiService } from '../consent-api.service';
import { configuredLanguages } from '../consent-config';
import { isRtl } from '../consent-draft';
import { ConsentContextType, NoticeLanguage } from '../consent.models';

/** Language step logic shared by the Material and Zard tracks (FR-002). */
@Directive()
export abstract class LanguageStepBase implements OnInit {
  @Input() text: any;
  @Input() selected: string | null = null;
  @Input() context: ConsentContextType = 'REGISTRATION';
  /** The project whose notice languages are listed; null: the central notice's. */
  @Input() projectId: number | null = null;
  /** The project's configured languages (config.languages); empty: every published language. */
  @Input() languageCodes: string[] = [];
  @Output() languageSelected = new EventEmitter<string>();

  languages: NoticeLanguage[] = [];
  loading = false;
  failed = false;

  protected consentApi = inject(ConsentApiService);
  // Zard's dialog container is OnPush: async updates must mark this view for checking.
  protected cdr = inject(ChangeDetectorRef);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading = true;
    this.failed = false;
    this.consentApi.getLanguages(this.context, this.projectId).subscribe({
      next: (languages) => {
        this.languages = configuredLanguages(languages, this.languageCodes);
        this.failed = this.languages.length === 0;
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: () => {
        this.languages = [];
        this.failed = true;
        this.loading = false;
        this.cdr.markForCheck();
      },
    });
  }

  /** Picker label: the language's own name, as the server sends it. */
  labelOf(language: NoticeLanguage): string {
    return language.nativeName || language.languageName;
  }

  /** The English name beside the native one, when they differ. */
  englishNameOf(language: NoticeLanguage): string {
    const label = this.labelOf(language);
    return language.languageName && language.languageName !== label ? language.languageName : '';
  }

  dirOf(language: NoticeLanguage): 'rtl' | null {
    return isRtl(language.languageCode, language.textDirection) ? 'rtl' : null;
  }

  select(code: string): void {
    this.languageSelected.emit(code);
  }
}
