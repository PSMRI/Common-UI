import { Component, ViewContainerRef, inject } from '@angular/core';
import { RegistrationService } from '../services/registration.service';
import { ConfirmationService } from 'src/app/app-modules/core/services';
import { AbstractControl, FormBuilder, FormControl, FormGroup, ValidationErrors, ValidatorFn, Validators, ReactiveFormsModule } from '@angular/forms';
import { RegistrarService } from '../services/registrar.service';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';
import { SetLanguageComponent } from 'src/app/app-modules/core/components/set-language.component';
import { HttpServiceService } from 'src/app/app-modules/core/services/http-service.service';
import * as moment from 'moment';
import { ZardDialogService } from 'Common-UI/v2/ui/dialog';
import { ConsentFormComponent } from './consent-form/consent-form.component';
import {
  RegistrationSuccessComponent,
  RegistrationSuccessData,
} from './registration-success/registration-success.component';
import { maskPhone } from '../../../src/consent/core/evidence.util';
import { SessionStorageService } from '../services/session-storage.service';
import { NgIf } from '@angular/common';
import { ZardStepperImports } from 'Common-UI/v2/ui/stepper';
import { cardImports } from 'Common-UI/v2/ui/card';
import { ZardButtonComponent } from 'Common-UI/v2/ui/button';
import { PersonalInformationComponent } from './personal-information/personal-information.component';
import { LocationInformationComponent } from './location-information/location-information.component';
import { OtherInformationComponent } from './other-information/other-information.component';
import { AbhaInformationComponent } from './abha-information/abha-information.component';
import {
  AccessLogService,
  ConsentApiService,
  ConsentConfigService,
  ConsentDialogResult,
  forRegisteredPatient,
  SaveConsentRequest,
  SaveConsentResponse,
  ConsentDialogService,
  isConsentFeatureEnabled,
  ResolvedConsentConfig,
} from 'Common-UI/v2/consent/public-api';

@Component({
    selector: 'app-registration',
    templateUrl: './registration.component.html',
    imports: [NgIf, ReactiveFormsModule, ...ZardStepperImports, ...cardImports, ZardButtonComponent, PersonalInformationComponent, LocationInformationComponent, OtherInformationComponent, AbhaInformationComponent]
})
export class RegistrationComponent {

  filteredFieldsData: any = [];
  enablePersonalInfo = false;
  enableLocationInfo = false;
  enableOtherInfo = false;
  enableAbhaInfo = false;
  personalInfoData: any;
  locationInfoData: any;
  otherInfoData: any;
  personalInfoFormValues: any;
  mainForm!: FormGroup;
  country = { id: 1, Name: 'India' };
  patientRevisit = false;
  revisitDataSubscription!: Subscription;
  currentLanguageSet: any;
  revisitData: any;
  abhaInfoData: any;
  serviceLine: any;
  consentGranted: any;
  consentResult: ConsentDialogResult | null = null;
  private readonly consentDialog = inject(ConsentDialogService);
  private readonly consentConfig = inject(ConsentConfigService);
  private readonly consentApi = inject(ConsentApiService);
  private readonly accessLog = inject(AccessLogService);
  disableGenerateOTP = false;
  today = new Date();


  constructor(
    private registrationService: RegistrationService,
    private confirmationService: ConfirmationService,
    private fb: FormBuilder,
    private registrarService: RegistrarService,
    private route: ActivatedRoute,
    private languageComponent: SetLanguageComponent,
    private httpServiceService: HttpServiceService,
    private sessionstorage:SessionStorageService,
    private router: Router,
    private readonly dialog: ZardDialogService,
    private readonly viewContainerRef: ViewContainerRef, ){
    this.mainForm = this.fb.group({
      // personalInfoForm: this.fb.group({}),
      personalInfoForm: this.fb.group({
        age: [null], // Add your age control here
        ageAtMarriage: [null],
        genderID: [null] // Add your ageAtMarriage control here
      }, { validators: ageAtMarriageValidator }),
      locationInfoForm: this.fb.group({}),
      otherInfoForm: this.fb.group({}),
      abhaInfoForm: this.fb.group({}),
    });
  }

  ngOnInit(){
    this.serviceLine =  this.sessionstorage.getItem('serviceName');
    this.fetchLanguageResponse();
    this.getRegistrationData();
    this.checkPatientRevisit();
    this.registrarService.healthIdMobVerificationCheck$.subscribe(
      (responseMob) => {
        if (responseMob !== null && responseMob !== undefined) {
          console.log("response to patch the details", responseMob)
          this.setHealthIdAfterGeneration(responseMob);
        }
      },
    );
    }

    minValidator(min: number): ValidatorFn {
      return (control: AbstractControl): { [key: string]: any } | null => {
        if (control.value === null || control.value === undefined) return null;
        const value = +control.value;
        return value >= min ? null : { minValue: { value: control.value } };
      };
    }
     
    maxValidator(max: number): ValidatorFn {
      return (control: AbstractControl): { [key: string]: any } | null => {
        if (control.value === null || control.value === undefined) return null;
        const value = +control.value;
        return value <= max ? null : { maxValue: { value: control.value } };
      };
    }

  allowTextValidator(allowText: string): ValidatorFn {
    return (control: AbstractControl): { [key: string]: any } | null => {
      if (!control.value) return null;

      const value = control.value;
      let regex: RegExp;

      switch (allowText) {
        case 'alpha':
          regex = /^[a-zA-Z]*$/;
          break;
        case 'numeric':
          regex = /^[0-9]*$/;
          break;
        case 'alphaNumeric':
          regex = /^[a-zA-Z0-9]*$/;
          break;
        case 'alphaWithSpace':
          regex = /^[a-zA-Z ]*$/;
          break;
        default:
          return null;
      }

      return regex.test(value) ? null : { allowText: { value: control.value } };
    };
  }

  get personalInfoFormGroup(): FormGroup{
    return this.mainForm.get('personalInfoForm') as FormGroup;
  }

  get locationInfoFormGroup(): FormGroup{
    return this.mainForm.get('locationInfoForm') as FormGroup;
  }

  get otherInfoFormGroup(): FormGroup{
    return this.mainForm.get('otherInfoForm') as FormGroup;
  }

  get abhaInfoFormGroup(): FormGroup{
    return this.mainForm.get('abhaInfoForm') as FormGroup;
  }

  // Wizard navigation. z-stepper is only the visual indicator, so the active
  // step is tracked here. enabledStepKeys lists the steps switched on (in
  // order), and currentStep indexes into it — replacing mat-stepper's
  // matStepperNext/Previous.
  currentStep = 0;

  get enabledStepKeys(): string[] {
    const keys: string[] = [];
    if (this.enablePersonalInfo) keys.push('personal');
    if (this.enableLocationInfo) keys.push('location');
    if (this.enableOtherInfo) keys.push('other');
    if (this.enableAbhaInfo) keys.push('abha');
    return keys;
  }

  get activeStepKey(): string {
    return this.enabledStepKeys[this.currentStep] ?? '';
  }

  get isLastStep(): boolean {
    return this.currentStep >= this.enabledStepKeys.length - 1;
  }

  private stepFormGroup(key: string): FormGroup | null {
    switch (key) {
      case 'personal':
        return this.personalInfoFormGroup;
      case 'location':
        return this.locationInfoFormGroup;
      case 'other':
        return this.otherInfoFormGroup;
      case 'abha':
        return this.abhaInfoFormGroup;
      default:
        return null;
    }
  }

  // Field config (fieldName + fieldTitle) for a step, mirroring stepFormGroup,
  // so the "required fields" alert can name the missing fields.
  private stepFieldConfig(key: string): any[] {
    switch (key) {
      case 'personal':
        return this.personalInfoData || [];
      case 'location':
        return this.locationInfoData || [];
      case 'other':
        return this.otherInfoData || [];
      case 'abha':
        return this.abhaInfoData || [];
      default:
        return [];
    }
  }

  // Split the invalid controls in a step group into two buckets: `required`
  // (empty mandatory fields) and `invalid` (filled but failing a format rule —
  // pattern / min / max length). This lets the caller show the right message
  // instead of labelling wrong-format input as "required".
  private categorizeInvalidFields(
    group: FormGroup | null,
    key: string
  ): { required: string[]; invalid: string[] } {
    const result: { required: string[]; invalid: string[] } = {
      required: [],
      invalid: [],
    };
    if (!group) return result;
    const titleByName: Record<string, string> = {};
    this.stepFieldConfig(key).forEach((field: any) => {
      if (field?.fieldName) {
        titleByName[field.fieldName] = field.fieldTitle || field.fieldName;
      }
    });
    Object.keys(group.controls).forEach((name) => {
      const control = group.get(name);
      if (control?.invalid) {
        const title = titleByName[name] || this.humanizeFieldName(name);
        if (control.errors?.['required']) {
          result.required.push(title);
        } else {
          result.invalid.push(title);
        }
      }
    });
    return result;
  }

  // Fallback label for a control that has no config entry (e.g. "genderID"
  // -> "Gender", "literacyStatus" -> "Literacy Status").
  private humanizeFieldName(name: string): string {
    return name
      .replace(/ID$/, '')
      .replace(/[_-]+/g, ' ')
      .replace(/([A-Z])/g, ' $1')
      .trim()
      .replace(/^./, (c) => c.toUpperCase());
  }

  // Show the mandatory-fields dialog with the missing field titles rendered as
  // red bullet items (matching the nurse/doctor validation dialogs), falling
  // back to a plain alert when there is no specific field to list.
  private showMandatory(titles: string[]): void {
    const title =
      this.currentLanguageSet?.alerts?.info?.mandatoryFields ||
      'Below fields are required';
    if (titles.length) {
      this.confirmationService.notify(title, titles);
    } else {
      this.confirmationService.alert(title, 'info');
    }
  }

  // Show the mandatory-fields dialog for empty required fields, otherwise a
  // "please enter valid data" list for fields that are filled but fail a format
  // rule — so wrong-format input is no longer reported as "required".
  private showValidationDialog(required: string[], invalid: string[]): void {
    if (required.length) {
      this.showMandatory(required);
    } else if (invalid.length) {
      const title =
        this.currentLanguageSet?.alerts?.info?.enterValidData ||
        'Please enter valid data in the following fields';
      this.confirmationService.notify(title, invalid);
    }
  }

  nextStep() {
    const group = this.stepFormGroup(this.activeStepKey);
    if (group?.invalid) {
      group.markAllAsTouched();
      const { required, invalid } = this.categorizeInvalidFields(
        group,
        this.activeStepKey
      );
      this.showValidationDialog(required, invalid);
      return;
    }
    if (this.currentStep < this.enabledStepKeys.length - 1) {
      this.currentStep++;
    }
  }

  previousStep() {
    if (this.currentStep > 0) {
      this.currentStep--;
    }
  }

  checkPatientRevisit() {
    if (this.route.snapshot.params['beneficiaryID'] !== undefined) {
      this.patientRevisit = true;
      this.callBeneficiaryDataObservable(
        this.route.snapshot.params['beneficiaryID']
      );
    } else if (this.route.snapshot.params['beneficiaryID'] === undefined) {
      this.patientRevisit = false;
    }
    this.openConsent();
  }

  openConsent() {
    if (this.patientRevisit === false && isConsentFeatureEnabled()) {
      // Feature 002: the project's configuration decides the dialog or the legacy pop-up (FR-023).
      this.consentConfig.load('REGISTRATION').subscribe({
        next: (config) =>
          config.config.enabled ? this.openConsentDialog(config) : this.openLegacyConsent(),
        error: () => this.openConsentDialog(),
      });
      return;
    }
    if (this.patientRevisit === false) {
      this.openLegacyConsent();
    }
  }

  private openConsentDialog(config?: ResolvedConsentConfig) {
    const mandatory = config ? config.config.mandatory : true;
    this.consentDialog
      .open({
        context: 'REGISTRATION',
        beneficiaryRegId: null,
        // The consent is saved once registration gives the patient a beneficiaryRegId.
        saveAfterRegistration: true,
        ...(config ? { config } : {}),
      })
      .subscribe((result) => {
        this.consentResult = result;
        if (mandatory && (result.outcome === 'BLOCKED' || result.outcome === 'NO_DECISION')) {
          this.router.navigate(['/registrar/search/']);
        }
      });
  }

  private openLegacyConsent() {
    const mdDialogRef = this.dialog.create<ConsentFormComponent, unknown>({
      zContent: ConsentFormComponent,
      zWidth: '50%',
      zHideFooter: true,
      zClosable: false,
      zViewContainerRef: this.viewContainerRef,
    });
    mdDialogRef.afterClosed().subscribe((consentProvided) => {
      this.consentGranted = consentProvided;
      this.registrarService.sendConsentStatus(consentProvided);
    });
  }

    /**
   *
   * Loading Data of Beneficiary as Observable
   */
    callBeneficiaryDataObservable(benID: any) {
      let data: any;
      this.revisitDataSubscription =
        this.registrarService.beneficiaryEditDetails$.subscribe(res => {
          if (res !== null && benID === res.beneficiaryID) {
            console.log('beneficiary revisit data', res);
            let addForm = res.otherFields;
            if(addForm !== undefined){
              let otherFieldsData = JSON.parse(res.otherFields);
              data = Object.assign({}, res, otherFieldsData)
            }
            else{
              data = Object.assign({}, res);
            }
            // let otherFieldsData = JSON.parse(res.otherFields);
            // let data = Object.assign({}, res, otherFieldsData)
            this.revisitData = Object.assign({}, data);
            this.accessLog.record('VIEW', 'REGISTRATION', this.revisitData.beneficiaryRegID);
            console.log('revist Data json', data);
          } else {
            this.redirectToSearch();
          }
        });
    }

    /**
     * One message after registration: the Beneficiary ID, plus the consent details when one was taken.
     * The consent from the pop-up is saved first, with the new patient's beneficiaryRegId: registration
     * returns only the Beneficiary ID, so the patient is looked up by it. Sent once; on failure the
     * message says so and staff can retry with the same request key.
     */
    finishRegistration(beneficiaryID: string, phone: string | null) {
      const pending = this.consentResult?.pendingSave;
      if (!pending) {
        this.showRegistrationSuccess({ beneficiaryID, consent: null, consentFailed: false });
        return;
      }
      this.consentResult = { ...this.consentResult!, pendingSave: null };
      const search = {
        beneficiaryRegID: null,
        beneficiaryName: null,
        beneficiaryID,
        phoneNo: null,
        HealthID: null,
        HealthIDNumber: null,
        familyId: null,
        identity: null,
      };
      const request = (regId: number) => forRegisteredPatient(pending.request, regId, phone);
      let sent: SaveConsentRequest | null = null;
      this.registrarService
        .identityQuickSearch(search)
        .pipe(
          map((res: any) => {
            const found = res?.data?.length === 1 ? res.data[0] : null;
            const regId = Number(found?.beneficiaryRegID);
            if (!regId) {
              throw new Error('Registered patient not found');
            }
            return regId;
          }),
          switchMap((regId) => {
            sent = request(regId);
            return this.consentApi.saveConsent(sent, pending.idempotencyKey);
          })
        )
        .subscribe({
          next: (saved: SaveConsentResponse) => {
            this.consentResult = { ...this.consentResult!, consentId: saved.consentId, syncStatus: saved.syncStatus };
            this.showRegistrationSuccess({
              beneficiaryID,
              consentFailed: false,
              consent: {
                consentId: saved.consentId,
                outcome: this.consentResult!.outcome,
                capturedAt: pending.request.capturedAt,
                syncStatus: saved.syncStatus,
                grievance: pending.grievance,
                grievanceText: pending.grievanceText,
                smsLine: this.smsLine(sent, saved, phone),
              },
            });
          },
          error: () => {
            this.showRegistrationSuccess({ beneficiaryID, consent: null, consentFailed: true }, () => {
              this.consentResult = { ...this.consentResult!, pendingSave: pending };
              this.finishRegistration(beneficiaryID, phone);
            });
          },
        });
    }

    private showRegistrationSuccess(data: RegistrationSuccessData, onRetry?: () => void) {
      this.dialog
        .create<RegistrationSuccessComponent, RegistrationSuccessData>({
          zContent: RegistrationSuccessComponent,
          zData: data,
          zMaskClosable: false,
          zClosable: false,
          zHideFooter: true,
          zWidth: 'min(520px, 95vw)',
        })
        .afterClosed()
        .subscribe((result) => {
          if (result === 'retry' && onRetry) {
            onRetry();
          }
        });
    }

    /** The SMS line, as on the consent confirmation (FR-014). */
    private smsLine(sent: SaveConsentRequest | null, saved: SaveConsentResponse, phone: string | null): string {
      const text = this.currentLanguageSet?.consent || {};
      const status = saved.notification ? saved.notification.status : 'NOT_REQUESTED';
      const keys: { [s: string]: string } = { SENT: 'smsSent', QUEUED: 'smsQueued', FAILED: 'smsFailed', NOT_REQUESTED: 'smsFailed' };
      const key = sent?.notify ? keys[status] : 'smsNoPhone';
      const shown = saved.notification?.maskedPhone || maskPhone(phone);
      return ((text[key] as string) || '').replace('{phone}', shown);
    }

    /** Real consent outcome for the registration payload; empty when the feature is off (FR-035). */
    consentFields(): { beneficiaryConsent?: boolean; consentId?: string | null } {
      if (!isConsentFeatureEnabled()) {
        return {};
      }
      const outcome = this.consentResult?.outcome;
      return {
        beneficiaryConsent: outcome === 'GRANTED' || outcome === 'PARTIAL',
        consentId: this.consentResult?.consentId || null,
      };
    }

    redirectToSearch() {
      setTimeout(() =>
        this.confirmationService.alert(
          this.currentLanguageSet.alerts.info.issueInFetchDetails,
          'info'
        )
      );
      this.router.navigate(['/registrar/search/']);
    }
  
  

  getRegistrationData(){
    let location: any = this.sessionstorage.getItem('locationData');
    let locationData = JSON.parse(location);
    let services: any = this.sessionstorage.getItem('services');
    let servicesData = JSON.parse(services);
    console.log('servicesData', servicesData);
    let reqObj = {
      serviceLine: this.sessionstorage.getItem('serviceName'),
      serviceLineId: this.sessionstorage.getItem('serviceID'),
      stateId: locationData.stateID,
      districtId: locationData.districtID,
      blockId: locationData.blockID,
      serviceProviderId: servicesData[0].serviceProviderID
    }
    console.log('reqObj', reqObj);
    this.registrationService.fetchAllRegistrationData(reqObj).subscribe((res: any) => {
      if(res && res.data && res.statusCode === 200){
        if(res.data.length > 0){
        this.filterData(res.data);
        } else {
      this.confirmationService.alert('No Project is mapped to the serviceline for choosed block', 'info')
        }
      }else {
        this.confirmationService.alert(res.errorMessage, 'error');
      }
    }, (err: any) => {
      this.confirmationService.alert(err.errorMessage, 'error');
    })
  }

  filterData(res: any) {
    this.filteredFieldsData = res.reduce((acc: { sectionId: number; sectionName: string; fields: any[] }[], curr: any) => {
        const existingSection = acc.find(section => section.sectionName === curr.sectionName && section.sectionId === curr.sectionId);
        if (existingSection) {
            existingSection.fields.push({...curr});
        } else {
            acc.push({
                sectionId: curr.sectionId,
                sectionName: curr.sectionName,
                fields: [{...curr}]
            });
        }
        return acc;
    }, [])
      .map((section: any) => ({
        ...section,
        fields: section.fields.sort((a: { rank: number; }, b: { rank: number; }) => a.rank - b.rank)
    }));
    console.log("filtered data", this.filteredFieldsData);
    this.enableSteps();
  }

  enableSteps(){
    this.filteredFieldsData.find((item: any) => {
      if(item.sectionName.toLowerCase() === "personal information"){
      this.enablePersonalInfo = true;
      this.personalInfoData = item.fields;
      }
      if(item.sectionName.toLowerCase() === "location information"){
      this.enableLocationInfo = true;
      this.locationInfoData = item.fields;
      }
      if(item.sectionName.toLowerCase() === "other information"){
      this.enableOtherInfo = true;
      this.otherInfoData = item.fields;
      }
      if(item.sectionName.toLowerCase() === "abha information"){
        // commented for current purpose will uncomment or remove later 
        // if(this.serviceLine === 'HWC' || this.serviceLine === 'TM'){
        this.abhaInfoData = item.fields;
        this.enableAbhaInfo = true;
        // }
      }
    });
    }

  onFormSubmit() {
    console.log('personalInfoFormValues - ', this.mainForm.value);
    // this.personalInfoFormValues = data;
  }


  submitBeneficiaryDetails() {
    if (this.mainForm.invalid) {
      this.mainForm.markAllAsTouched();
      const required: string[] = [];
      const invalid: string[] = [];
      this.enabledStepKeys.forEach((key) => {
        const categorized = this.categorizeInvalidFields(
          this.stepFormGroup(key),
          key
        );
        required.push(...categorized.required);
        invalid.push(...categorized.invalid);
      });
      this.showValidationDialog(required, invalid);
      return;
    }
    console.log('registration data', this.mainForm);
    const newDate = this.dateFormatChange();
    const valueToSend = this.mainForm.value;
    valueToSend.personalInfoForm.dob = newDate;
    const iEMRForm: any = this.iEMRForm();
    const phoneMaps = iEMRForm.benPhoneMaps;

    // createdBy, vanID, servicePointID
    const serviceLineDetails: any = this.sessionstorage.getItem('serviceLineDetails');
    const servicePointDetails = JSON.parse(serviceLineDetails);
    iEMRForm['vanID'] = servicePointDetails.vanID;
    iEMRForm['parkingPlaceID'] = servicePointDetails.parkingPlaceID;
    iEMRForm['createdBy'] = this.sessionstorage.getItem('userName');
    iEMRForm['providerServiceMapID'] = this.sessionstorage.getItem('providerServiceID');
    iEMRForm['providerServiceMapId'] = this.sessionstorage.getItem('providerServiceID');
    phoneMaps[0]['vanID'] = servicePointDetails.vanID;
    phoneMaps[0]['parkingPlaceID'] = servicePointDetails.parkingPlaceID;
    phoneMaps[0]['createdBy'] = this.sessionstorage.getItem('userName');
    console.log('iemrform', iEMRForm);
    const mainForm = this.mainFormData();
    console.log('mainForm', mainForm);
    console.log('personalInfoFormGENDER', this.mainForm.controls['personalInfoForm'].value);
    const remaingData = this.findMissingKeys(iEMRForm, mainForm)
    let finalRqObj = {
      ...remaingData,
      ...iEMRForm
    }
    console.log('finalRqObj', finalRqObj);
    this.registrarService.submitBeneficiary(finalRqObj).subscribe((res: any) => {
      if (res.statusCode === 200) {
        const responseValue = res.data.response;
        const benId = responseValue.replace(/^\D+/g, '');
          const txt = res.data.response;
          const numb = txt.replace(/\D/g, '');
          if (numb) {
            this.finishRegistration(numb, phoneMaps?.[0]?.phoneNo || null);
          } else {
            this.confirmationService.alert(res.data.response, 'success');
          }
          const reqObj = {
            beneficiaryRegID: null,
            beneficiaryID: numb,
            healthId: this.mainForm.controls['abhaInfoForm'].value['healthIdNumber'],
            healthIdNumber: this.mainForm.controls['abhaInfoForm'].value['healthIdNumber'],
            providerServiceMapId: this.sessionstorage.getItem('providerServiceID'),
            authenticationMode: null,
            createdBy: this.sessionstorage.getItem('userName'),
          };
          if 
            (this.mainForm.controls['abhaInfoForm'].value['healthIdNumber'] !== undefined &&
            this.mainForm.controls['abhaInfoForm'].value['healthIdNumber'] !== null)  {
            this.registrarService.mapHealthId(reqObj).subscribe((res: any) => {
              if (res.statusCode === 200) {
                // this.confirmationService.alert(res.data.response, 'success');
                console.log('success');
              } else {
                this.confirmationService.alert(
                  this.currentLanguageSet.alerts.info.issueInSavngData,
                  'error',
                );
              }
            });
          }
        this.mainForm.reset();
        this.disableGenerateOTP = false;
        this.router.navigate(['/registrar/search/']);
        // this.confirmationService.alert(res.data.response, 'success');
        // this.mainForm.reset();
      } 

      else {
        this.confirmationService.alert(
          this.currentLanguageSet.alerts.info.issueInSavngData,
          'error',
        );
      }
      
      // else {
      //   this.confirmationService.alert(
      //     'issue in saving the data',
      //     'error'
      //   );
      // }
    });
  }

  iEMRForm() {
    const personalForm = Object.assign(
      {},
      this.mainForm.get('personalInfoForm') as FormGroup
    );
    const demographicsForm = Object.assign(
      {},
      this.mainForm.get('locationInfoForm') as FormGroup
    );
    const othersForm = Object.assign(
      {},
      this.mainForm.get('otherInfoForm') as FormGroup
    );

    const abhaForm = Object.assign(
      {},
      this.mainForm.get('abhaInfoForm') as FormGroup
    );
    // const iEMRids = this.iEMRids(othersForm.govID, othersForm.otherGovID);
    const finalForm = {
      beneficiaryConsent: true,
      ...this.consentFields(),
      dob: personalForm.controls['dOB']?.value,
      benImage: personalForm.controls['image']?.value || null,
      changeInBenImage:
        personalForm.controls['imageChangeFlag']?.value || false,

      i_bendemographics: {
        monthlyFamilyIncome: personalForm.controls['monthlyFamilyIncome']?.value || null,
        occupationName: personalForm.controls['occupationName']?.value || null,
        communityName: othersForm.controls['communityName']?.value || null,
        countryID: this.country.id || null,
        countryName: this.country.Name || null,
        stateID: demographicsForm.controls['stateID']?.value  || null,
        stateName: demographicsForm.controls['stateName']?.value || null,
        districtID: demographicsForm.controls['districtID']?.value || null,
        districtName: demographicsForm.controls['districtName']?.value || null,
        blockID: demographicsForm.controls['blockID']?.value || null,
        blockName: demographicsForm.controls['blockName']?.value || null,
        districtBranchID:
          demographicsForm.controls['districtBranchID']?.value || null,
        districtBranchName: demographicsForm.controls['districtBranchName']?.value || null,
        zoneID: demographicsForm.controls['zoneID']?.value || null,
        zoneName: demographicsForm.controls['zoneName']?.value || null,
        // parkingPlaceID: demographicsForm.controls['parkingPlace']?.value || null,
        parkingPlaceName: demographicsForm.controls['parkingPlaceName']?.value || null,
        servicePointID: this.sessionstorage.getItem('servicePointID') || null,
        servicePointName: this.sessionstorage.getItem('servicePointName') || null,
        habitation: demographicsForm.controls['habitation']?.value || null,
        pinCode: demographicsForm.controls['pinCode']?.value || null,
        addressLine1: demographicsForm.controls['addressLine1']?.value || null,
        addressLine2: demographicsForm.controls['addressLine2']?.value || null,
        addressLine3: demographicsForm.controls['addressLine3']?.value || null,
        religionName: othersForm.controls['religionName']?.value || null,
      },
      abha: abhaForm.controls['healthIdNumber']?.value || null,
      genderID: (() => {
        const genderName = personalForm.controls['genderName']?.value;
        if (genderName === 'Female') {
            return 2;
        } else if (genderName === 'Male') {
            return 1;
        } else if (genderName === 'Transgender') {
            return 3;
        } else {
            return null;
        }
    })(),
      benPhoneMaps: [
        {
          // parentBenRegID: personalForm.controls['parentRegID']?.value,
          phoneNo: personalForm.controls['phoneNo']?.value,
          phoneTypeID: this.makePhoneTypeID(personalForm.controls['phoneNo']?.value),
          // benRelationshipID: personalForm.controls['parentRelation']?.value,
        },
      ],
    };
    return finalForm;
  }

  mainFormData(){
    const mainForm = {
    ...this.mainForm.controls['personalInfoForm'].value,
    ...this.mainForm.controls['locationInfoForm'].value,
    ...this.mainForm.controls['otherInfoForm'].value,
    ...this.mainForm.controls['abhaInfoForm'].value,
    }
    return mainForm;
  }

  findMissingKeys(iemrForm: any , mainForm: any): any {
    const differences: { [key: string]: any } = {};

    // Add keys from mainForm that are not in iemrForm
    for (const key in mainForm) {
      if (!(key in iemrForm.i_bendemographics) && !(key in iemrForm.benPhoneMaps)) {
        differences[key] = mainForm[key];
      }
    }
    if (differences['dob']) {
      const dobDate = new Date(differences['dob']);
      differences['dob'] = dobDate.toISOString();
    }
    return differences;
  }

  makePhoneTypeID(phoneNo: any) {
    if (phoneNo) {
      return 1;
    } else {
      return null;
    }
  }

    /**
   *
   * Update Beneficiary Form & Don't Move the Beneficiary To Nurse Worklist
   */
    updateBeneficiaryDetails(passToNurse = false) {  
        const finalReqObj: any = this.updateBenDataManipulation();
        finalReqObj['passToNurse'] = passToNurse;
  
        this.registrarService
          .updateBeneficiary(finalReqObj)
          .subscribe((res: any) => {
            if (res && res.statusCode === 200) {
              this.accessLog.record('EDIT', 'REGISTRATION', this.revisitData?.beneficiaryRegID);
              this.confirmationService.alert(res.data.response, 'success');
              const personalForm = Object.assign(
                {},
                this.mainForm.value.personalInfoForm,
              );
              console.log("personalForm",personalForm);
              const reqObj = {
                beneficiaryRegID: null,
                beneficiaryID: personalForm.beneficiaryID,
                healthId: this.mainForm.controls['abhaInfoForm'].value['healthIdNumber'],
                healthIdNumber: this.mainForm.controls['abhaInfoForm'].value['healthIdNumber'],
                authenticationMode: null,
                providerServiceMapId: this.sessionstorage.getItem('providerServiceID'),
                createdBy: this.sessionstorage.getItem('userName'),
              };
              this.router.navigate(['/registrar/search/']);
            } 
            else {
              this.confirmationService.alert(res.errorMessage, 'error');
            }
          });
    }

  updateBenDataManipulation() {
    console.log('registration data', this.mainForm);
    const newDate = this.dateFormatChange();
    const valueToSend = this.mainForm.value;
    valueToSend.personalInfoForm.dob = newDate;
    const iEMRForm: any = this.iEMRFormUpdate();
    const phoneMaps = iEMRForm.benPhoneMaps;

    const serviceLineDetails: any = this.sessionstorage.getItem('serviceLineDetails');
    const servicePointDetails = JSON.parse(serviceLineDetails);

    iEMRForm['vanID'] = servicePointDetails.vanID;
    iEMRForm['parkingPlaceID'] = servicePointDetails.parkingPlaceID;
    iEMRForm['createdBy'] = this.sessionstorage.getItem('userName');
    // phoneMaps[0]['vanID'] = servicePointDetails.vanID;
    // phoneMaps[0]['parkingPlaceID'] = servicePointDetails.parkingPlaceID;
    // phoneMaps[0]['modifiedBy'] = this.sessionstorage.getItem('userName');
    const mainForm = this.mainFormData();
    console.log('mainForm', mainForm);
    const remaingData = this.findMissingKeys(iEMRForm, mainForm)
    let finalRqObj = {
      ...remaingData,
      ...iEMRForm
    }
    return finalRqObj;
  }

  iEMRFormUpdate() {
    const personalForm = Object.assign(
      {},
      this.mainForm.get('personalInfoForm') as FormGroup
    );
    const demographicsForm = Object.assign(
      {},
      this.mainForm.get('locationInfoForm') as FormGroup
    );
    const othersForm = Object.assign(
      {},
      this.mainForm.get('otherInfoForm') as FormGroup
    );
    const abhaForm = Object.assign(
      {},
      this.mainForm.get('abhaInfoForm') as FormGroup
    );
    const serviceLineDetails: any = this.sessionstorage.getItem('serviceLineDetails');
    const servicePointDetails = JSON.parse(serviceLineDetails);
    const finalForm = {
      beneficiaryRegID: personalForm.controls['beneficiaryRegID']?.value || null,
      i_bendemographics: {
        beneficiaryRegID: personalForm.controls['beneficiaryRegID']?.value || null,
                // incomeStatusID: personalForm.controls[income,
        // incomeStatusName: personalForm.controls['incomeName']?.value,
        monthlyFamilyIncome: personalForm.controls['monthlyFamilyIncome']?.value || null,
        // occupationID: personalForm.controls[occupation || null,
        occupationName: personalForm.controls['occupationName']?.value || null,
        communityName: othersForm.controls['communityName']?.value || null,
        countryID: this.country.id || null,
        countryName: this.country.Name || null,
        // educationID: personalForm.controls[educationQualification || null,
        // educationName: personalForm.controls['educationQualificationName']?.value || null,
        // communityID: othersForm.controls[community || null,
        // religionID: othersForm.controls[religion || null,
        // religionName: othersForm.controls['religionOther']?.value || null,
        // countryName: this.country.Name || null,
        stateID: demographicsForm.controls['stateID']?.value  || null,
        stateName: demographicsForm.controls['stateName']?.value || null,
        districtID: demographicsForm.controls['districtID']?.value || null,
        districtName: demographicsForm.controls['districtName']?.value || null,
        blockID: demographicsForm.controls['blockID']?.value || null,
        blockName: demographicsForm.controls['blockName']?.value || null,
        districtBranchID:
          demographicsForm.controls['districtBranchID']?.value || null,
        districtBranchName: demographicsForm.controls['districtBranchName']?.value || null,
        zoneID: demographicsForm.controls['zoneID']?.value || null,
        zoneName: demographicsForm.controls['zoneName']?.value || null,
        // parkingPlaceID: demographicsForm.controls['parkingPlace']?.value || null,
        parkingPlaceName: demographicsForm.controls['parkingPlaceName']?.value || null,
        servicePointID: this.sessionstorage.getItem('servicePointID') || null,
        servicePointName: this.sessionstorage.getItem('servicePointName') || null,
        habitation: demographicsForm.controls['habitation']?.value || null,
        pinCode: demographicsForm.controls['pincode']?.value || null,
        addressLine1: demographicsForm.controls['addressLine1']?.value || null,
        addressLine2: demographicsForm.controls['addressLine2']?.value || null,
        addressLine3: demographicsForm.controls['addressLine3']?.value || null,
        religionName: othersForm.controls['religionName']?.value || null,
      },
      abha: abhaForm.controls['healthIdNumber']?.value || null,
      genderID: (() => {
        const genderName = personalForm.controls['genderName']?.value;
        if (genderName === 'Female') {
            return 2;
        } else if (genderName === 'Male') {
            return 1;
        } else if (genderName === 'Transgender') {
            return 3;
        } else {
            return null;
        }
    })(),
      benPhoneMaps: [
        {
          // benPhMapID: this.getBenPhMapID(personalForm.controls.benPhMapID),
          beneficiaryRegID: personalForm.controls['beneficiaryRegID']?.value || null,
          parentBenRegID: personalForm.controls['beneficiaryRegID']?.value || null,
          benRelationshipID: personalForm.controls['parentRelation']?.value || null,
          // benRelationshipType: {
            // benRelationshipID: personalForm.controls['parentRelation']?.value,
            // benRelationshipType: this.getRelationTypeForUpdate(
            //   personalForm.controls['parentRelation']?.value,
            //   personalForm.controls['benRelationshipType']?.value
            // ),
          // },
          phoneNo: personalForm.controls['phoneNo']?.value,
          vanID: servicePointDetails.vanID,
          parkingPlaceID: servicePointDetails.parkingPlaceID,
          modifiedBy: this.sessionstorage.getItem('userName'), 
        },
      ],
      beneficiaryID: personalForm.controls['beneficiaryID']?.value || null,
      changeInSelfDetails: true,
      changeInOtherDetails: true,
      changeInAssociations: true,
      changeInAddress: true,
      changeInContacts: true


    };

    return finalForm;
  }

  getBenPhMapID(benPhMapID: any) {
    if (benPhMapID === 'null') {
      return null;
    } else {
      return benPhMapID;
    }
  }
  getRelationTypeForUpdate(parentRelation: any, benRelationshipType: any) {
    if (parentRelation === 1) {
      return 'Self';
    } else if (parentRelation === 11) {
      return 'Other';
    } else {
      return null;
    }
  }

  dateFormatChange() {
    const dob = new Date(this.mainForm.controls['personalInfoForm'].value.dOB);
    let date =  moment(dob).format('YYYY-MM-DDThh:mm:ssZ');

    return date;
  }

  ngDoCheck() {
    this.fetchLanguageResponse();
  }

  fetchLanguageResponse() {
    this.languageComponent = new SetLanguageComponent(this.httpServiceService);
    this.languageComponent.setLanguage();
    this.currentLanguageSet = this.languageComponent.currentLanguageObject;
  }

  ngOnDestroy() {
    if (this.patientRevisit && this.revisitDataSubscription) {
      this.revisitDataSubscription.unsubscribe();
      this.registrarService.clearBeneficiaryEditDetails();
    }
  }

  NavigateToFamilyTagging() {
    let benFullName =
      this.revisitData.firstName !== undefined &&
      this.revisitData.firstName !== null
        ? this.revisitData.firstName
        : null;
    if (
      this.revisitData.lastName !== undefined &&
      this.revisitData.lastName !== null &&
      this.revisitData.lastName !== ''
    ) {
      benFullName = benFullName + ' ' + this.revisitData.lastName;
    }

    const reqObj = {
      beneficiaryRegID: this.revisitData.beneficiaryRegID,
      familyName:
        this.revisitData.familyName !== null &&
        this.revisitData.familyName !== undefined
          ? this.revisitData.familyName
          : this.revisitData.lastName,
      familyId:
        this.revisitData.familyId !== null &&
        this.revisitData.familyId !== undefined
          ? this.revisitData.familyId
          : null,
      beneficiaryName: benFullName,
      benStateId: this.revisitData.i_bendemographics.stateID !== null &&
      this.revisitData.i_bendemographics.stateID !== undefined
        ? this.revisitData.i_bendemographics.stateID
        : null,
      benDistrictId:
        this.revisitData.i_bendemographics.districtID !== null &&
        this.revisitData.i_bendemographics.districtID !== undefined
          ? this.revisitData.i_bendemographics.districtID
          : null,
      benBlockId:
        this.revisitData.i_bendemographics.blockID !== null &&
        this.revisitData.i_bendemographics.blockID !== undefined
          ? this.revisitData.i_bendemographics.blockID
          : null,
      benVillageId:
        this.revisitData.i_bendemographics.districtBranchID !== null &&
        this.revisitData.i_bendemographics.districtBranchID !== undefined
          ? this.revisitData.i_bendemographics.districtBranchID
          : null,
      beneficiaryId: this.revisitData.beneficiaryID,
    };
    this.router.navigate(['/registrar/familyTagging', reqObj]);
  }

  setHealthIdAfterGeneration(result: any) {
    (<FormGroup>(
      this.mainForm.controls['otherInfoForm']
    )).patchValue({ healthId: result.healthIdNumber });
    (<FormGroup>(
      this.mainForm.controls['otherInfoForm']
    )).patchValue({ healthIdNumber: result.healthIdNumber });
    (<FormGroup>(
      this.mainForm.controls['personalInfoForm']
    )).patchValue({ firstName: result.firstName });
    (<FormGroup>(
      this.mainForm.controls['personalInfoForm']
    )).patchValue({ lastName: result.lastName });
    (<FormGroup>(
      this.mainForm.controls['personalInfoForm']
    )).patchValue({ phoneNo: result.phoneNo });
    (<FormGroup>(
      this.mainForm.controls['personalInfoForm']
    )).patchValue({ gender: result.gender });
    (<FormGroup>(
      this.mainForm.controls['personalInfoForm']
    )).patchValue({ genderName: result.genderName });
    (<FormGroup>(
      this.mainForm.controls['locationInfoForm']
    )).patchValue({ stateID: result.stateID });
    (<FormGroup>(
      this.mainForm.controls['locationInfoForm']
    )).patchValue({ stateName: result.stateName });
    (<FormGroup>(
      this.mainForm.controls['locationInfoForm']
    )).patchValue({ districtID: result.districtID });
    (<FormGroup>(
      this.mainForm.controls['locationInfoForm']
    )).patchValue({ districtName: result.districtName });
    console.log("location data after patching abha details", this.mainForm.controls['locationInfoForm'].value);
    this.registrarService.setAbhaLocationDetailsonFetch(this.mainForm.controls['locationInfoForm'].value);

    const parts = result.dob.split('/');
    const parsedDate = new Date(
      parseInt(parts[2]),
      parseInt(parts[1]) - 1,
      parseInt(parts[0]),
    );
    (<FormGroup>(
      this.mainForm.controls['personalInfoForm']
    )).patchValue({ dob: parsedDate });

    if (
      result.dob &&
      (<FormGroup>(
        this.mainForm.controls['personalInfoForm']
      )).controls['dOB'].valid
    ) {
      const dateDiff = Date.now() - parsedDate.getTime();
      const age = new Date(dateDiff);
      const yob = Math.abs(age.getFullYear() - 1970);
      const mob = Math.abs(age.getMonth());
      const dob = Math.abs(age.getDate() - 1);
      this.today = new Date();
      if (yob > 0) {
        (<FormGroup>(
          this.mainForm.controls['personalInfoForm']
        )).patchValue({ age: yob });
        (<FormGroup>(
          this.mainForm.controls['personalInfoForm']
        )).patchValue({ ageUnit: 'Years' });
      } else if (mob > 0) {
        (<FormGroup>(
          this.mainForm.controls['personalInfoForm']
        )).patchValue({ age: mob });
        (<FormGroup>(
          this.mainForm.controls['personalInfoForm']
        )).patchValue({ ageUnit: 'Months' });
      } else if (dob > 0) {
        (<FormGroup>(
          this.mainForm.controls['personalInfoForm']
        )).patchValue({ age: dob });
        (<FormGroup>(
          this.mainForm.controls['personalInfoForm']
        )).patchValue({ ageUnit: 'Days' });
      }
      if (parsedDate.setHours(0, 0, 0, 0) === this.today.setHours(0, 0, 0, 0)) {
        (<FormGroup>(
          this.mainForm.controls['personalInfoForm']
        )).patchValue({ age: 1 });
        (<FormGroup>(
          this.mainForm.controls['personalInfoForm']
        )).patchValue({ ageUnit: 'Day' });
      }
    }
  }

}
function ageAtMarriageValidator(control: AbstractControl): ValidationErrors | null {
  const age = control.get('age')?.value;
  const ageAtMarriage = control.get('ageAtMarriage')?.value;

  if (ageAtMarriage && ageAtMarriage > age) {
    return { ageAtMarriageInvalid: true };
  }

  return null;
}
