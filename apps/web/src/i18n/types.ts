export type SupportedLanguage = 'en' | 'hi' | 'mr';

export interface TranslationSchema {
  brand: {
    name: string;
    tagline: string;
    headline: string;
    description: string;
    commoditiesTag: string;
  };
  highlights: {
    lotTracking: {
      title: string;
      desc: string;
    };
    millingYield: {
      title: string;
      desc: string;
    };
    multiWarehouse: {
      title: string;
      desc: string;
    };
  };
  auth: {
    welcomeBack: string;
    subtitle: string;
    emailLabel: string;
    emailPlaceholder: string;
    passwordLabel: string;
    passwordPlaceholder: string;
    showPassword: string;
    hidePassword: string;
    forgotPassword: string;
    forgotPasswordNotice: string;
    signInButton: string;
    signingIn: string;
    pendingIntegrationTitle: string;
    pendingIntegrationMessage: string;
    invalidCredentials: string;
    configMissing: string;
    genericError: string;
    createAccountLink: string;
    alreadyHaveAccount: string;
    registerTitle: string;
    registerSubtitle: string;
    fullNameLabel: string;
    fullNamePlaceholder: string;
    confirmPasswordLabel: string;
    confirmPasswordPlaceholder: string;
    signUpButton: string;
    signingUp: string;
    emailVerificationSentTitle: string;
    emailVerificationSentMessage: string;
    emailVerificationCheckInbox: string;
    userAlreadyRegistered: string;
    rateLimitExceeded: string;
  };
  dashboard: {
    title: string;
    subtitle: string;
    signedInAs: string;
    userId: string;
    sessionStatus: string;
    sessionActive: string;
    signOutButton: string;
    signingOut: string;
    placeholderNote: string;
  };
  workspace: {
    shellTitle: string;
    welcomePrefix: string;
    ownerBadge: string;
    businessName: string;
    businessType: string;
    defaultLanguage: string;
    businessId: string;
    role: string;
    statusActive: string;
    setupComplete: string;
    setupNotice: string;
    loadingBusiness: string;
  };
  onboarding: {
    welcome: string;
    ownerRegistered: string;
    onboardingNote: string;
    goToDashboard: string;
    title: string;
    subtitle: string;
    businessNameLabel: string;
    businessNamePlaceholder: string;
    businessTypeLabel: string;
    types: {
      dalMill: string;
      dalMillDesc: string;
      trading: string;
      tradingDesc: string;
      both: string;
      bothDesc: string;
    };
    defaultLanguageLabel: string;
    defaultLanguageHelp: string;
    submitButton: string;
    submitting: string;
    existingRedirect: string;
    errorTitle: string;
  };
  validation: {
    fullNameRequired: string;
    fullNameMinLength: string;
    emailRequired: string;
    emailInvalid: string;
    passwordRequired: string;
    passwordMinLength: string;
    confirmPasswordRequired: string;
    passwordMismatch: string;
    businessNameRequired: string;
    businessNameMinLength: string;
    businessTypeRequired: string;
  };
  footer: {
    copyright: string;
    securityNote: string;
  };
  language: {
    selectorLabel: string;
    en: string;
    hi: string;
    mr: string;
  };
}
