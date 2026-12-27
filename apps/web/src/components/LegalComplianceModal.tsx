import React, { useEffect, useId, useRef, useState } from 'react';
import { ShieldCheck, FileText, Users, Building2, Clock, Mail, X } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import { FloatingModalPortal } from './FloatingModalPortal';

export type LegalTab = 'privacy' | 'dpa' | 'terms' | 'grievance';

interface LegalComplianceModalProps {
  isOpen: boolean;
  initialTab?: LegalTab;
  grievanceOfficerName?: string;
  grievanceOfficerEmail?: string;
  onClose: () => void;
}

/**
 * Floating Legal, Privacy Policy, B2B DPA, and Grievance Officer disclosure modal
 * aligned with India's IT Act / SPDI Rules, 2011 and DPDP Act, 2023 / Rules, 2025.
 */
export const LegalComplianceModal: React.FC<LegalComplianceModalProps> = ({
  isOpen,
  initialTab = 'privacy',
  grievanceOfficerName,
  grievanceOfficerEmail,
  onClose,
}) => {
  const { t } = useTranslation();
  const copy = t.legal;
  const titleId = useId();
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const [activeTab, setActiveTab] = useState<LegalTab>(initialTab);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [initialTab, isOpen, onClose]);

  const resolvedOfficerName = grievanceOfficerName?.trim() || copy.defaultOfficerName;
  const resolvedOfficerEmail = grievanceOfficerEmail?.trim() || copy.defaultOfficerEmail;

  const tabs: Array<{ id: LegalTab; label: string }> = [
    { id: 'privacy', label: copy.tabs.privacy },
    { id: 'dpa', label: copy.tabs.dpa },
    { id: 'terms', label: copy.tabs.terms },
    { id: 'grievance', label: copy.tabs.grievance },
  ];

  return (
    <FloatingModalPortal
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy={titleId}
      backdropClassName="z-[110] bg-slate-900/35 dark:bg-slate-950/60 backdrop-blur-[3px] overscroll-contain"
      panelClassName="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_22px_54px_-10px_rgba(21,84,138,0.3),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:border-[#383F4B] dark:bg-[#181B20] dark:shadow-[0_26px_58px_-10px_rgba(0,0,0,0.8)] dark:ring-[#4B5563]/20"
    >
      {/* Modal Header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5E9EF] px-5 py-4 dark:border-[#2A2F38]">
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#15548A]/10 text-[#15548A] dark:bg-[#2A2F38] dark:text-[#F4C452]">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="mb-1 h-1 w-7 rounded-full bg-[#F4B51B]" aria-hidden="true" />
            <h2
              id={titleId}
              className="truncate text-base font-extrabold tracking-tight text-[#202B36] dark:text-[#ECEEF2]"
            >
              {copy.modalTitle}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
              {copy.modalSubtitle}
            </p>
          </div>
        </div>
        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          aria-label={t.workspace.closeDialog}
          title={t.workspace.closeDialog}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#64748B] transition-colors hover:bg-[#E5E9EF]/60 hover:text-[#202B36] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#9CA3AF] dark:hover:bg-[#282D37] dark:hover:text-[#ECEEF2]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Tab Bar */}
      <div
        role="tablist"
        aria-label={copy.modalTitle}
        className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-[#E5E9EF] bg-[#F7F8F7]/80 px-5 py-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]/80"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                isActive
                  ? 'bg-[#15548A] text-white shadow-2xs dark:bg-[#2C313A] dark:text-[#F4C452]'
                  : 'text-[#64748B] hover:bg-white hover:text-[#202B36] dark:text-[#9CA3AF] dark:hover:bg-[#1E2229] dark:hover:text-[#ECEEF2]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Scrollable Content */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-4 text-xs sm:text-sm leading-relaxed text-[#334155] dark:text-[#D1D5DB] dashboard-scrollbar">
        {/* Draft Status Banner */}
        <div className="rounded-xl border border-[#F4B51B]/45 bg-[#F4B51B]/12 px-3.5 py-2.5 text-xs font-medium text-[#7C5200] dark:border-[#B8892D]/35 dark:bg-[#C99738]/12 dark:text-[#F4C452]">
          {copy.draftNotice}
        </div>

        <div key={activeTab} className="dhaanya-page-enter space-y-4">
          {activeTab === 'privacy' && (
            <>
              <section className="space-y-1.5">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  <FileText className="h-4 w-4 text-[#15548A] dark:text-[#F4C452]" />
                  <span>{copy.privacy.scopeTitle}</span>
                </h3>
                <p>{copy.privacy.scopeBody}</p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  {copy.privacy.dataCollectedTitle}
                </h3>
                <p>{copy.privacy.dataCollectedBody}</p>
              </section>

              <section className="space-y-1.5">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  <Clock className="h-4 w-4 text-[#15548A] dark:text-[#F4C452]" />
                  <span>{copy.privacy.retentionTitle}</span>
                </h3>
                <p>{copy.privacy.retentionBody}</p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  {copy.privacy.securityTitle}
                </h3>
                <p>{copy.privacy.securityBody}</p>
              </section>
            </>
          )}

          {activeTab === 'dpa' && (
            <>
              <section className="space-y-1.5">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  <Users className="h-4 w-4 text-[#15548A] dark:text-[#F4C452]" />
                  <span>{copy.dpa.rolesTitle}</span>
                </h3>
                <p>{copy.dpa.rolesBody}</p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  {copy.dpa.instructionsTitle}
                </h3>
                <p>{copy.dpa.instructionsBody}</p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  {copy.dpa.ledgerIntegrityTitle}
                </h3>
                <p>{copy.dpa.ledgerIntegrityBody}</p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  {copy.dpa.offboardingTitle}
                </h3>
                <p>{copy.dpa.offboardingBody}</p>
              </section>
            </>
          )}

          {activeTab === 'terms' && (
            <>
              <section className="space-y-1.5">
                <h3 className="flex items-center gap-2 text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  <Building2 className="h-4 w-4 text-[#15548A] dark:text-[#F4C452]" />
                  <span>{copy.terms.usageTitle}</span>
                </h3>
                <p>{copy.terms.usageBody}</p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  {copy.terms.subProcessorsTitle}
                </h3>
                <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm">
                  <li>{copy.terms.subProcessorSupabase}</li>
                  <li>{copy.terms.subProcessorRender}</li>
                  <li>{copy.terms.subProcessorEdge}</li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  {copy.terms.breachNoticeTitle}
                </h3>
                <p>{copy.terms.breachNoticeBody}</p>
              </section>
            </>
          )}

          {activeTab === 'grievance' && (
            <section className="space-y-3">
              <div className="rounded-2xl border border-[#D7DEE7] bg-[#F7F8F7] p-4 dark:border-[#2A2F38] dark:bg-[#13161B] space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  <Mail className="h-4 w-4 text-[#15548A] dark:text-[#F4C452]" />
                  <span>{copy.grievance.cardTitle}</span>
                </div>
                <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
                  {copy.grievance.cardDesc}
                </p>
                <dl className="grid grid-cols-1 gap-2 pt-1 text-xs sm:grid-cols-2">
                  <div className="rounded-xl border border-[#E5E9EF] bg-white px-3 py-2 dark:border-[#2A2F38] dark:bg-[#181B20]">
                    <dt className="font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                      {copy.grievance.officerNameLabel}
                    </dt>
                    <dd className="mt-0.5 font-bold text-[#202B36] dark:text-[#ECEEF2]">
                      {resolvedOfficerName}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-[#E5E9EF] bg-white px-3 py-2 dark:border-[#2A2F38] dark:bg-[#181B20]">
                    <dt className="font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                      {copy.grievance.officerEmailLabel}
                    </dt>
                    <dd className="mt-0.5 font-bold text-[#15548A] dark:text-[#F4C452] break-all">
                      {resolvedOfficerEmail}
                    </dd>
                  </div>
                </dl>
              </div>
              <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
                {copy.grievance.timelineNote}
              </p>
            </section>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="flex shrink-0 items-center justify-end border-t border-[#E5E9EF] px-5 py-3 dark:border-[#2A2F38]">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-9 items-center justify-center rounded-xl bg-[#15548A] px-4 text-xs font-bold text-white shadow-2xs transition-colors hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47]"
        >
          {t.workspace.okButton}
        </button>
      </div>
    </FloatingModalPortal>
  );
};

interface LegalComplianceLinkProps {
  className?: string;
}

/**
 * Self-contained footer link button that opens the LegalComplianceModal on Auth & Onboarding screens.
 */
export const LegalComplianceLink: React.FC<LegalComplianceLinkProps> = ({ className = '' }) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={`inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#15548A] underline-offset-4 hover:underline dark:text-[#9CA3AF] dark:hover:text-[#F4C452] transition-colors focus:outline-hidden ${className}`}
      >
        <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{t.footer.legalLink}</span>
      </button>
      <LegalComplianceModal isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
};
