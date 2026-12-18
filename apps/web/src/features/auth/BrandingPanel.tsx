import React from 'react';
import { PackageCheck, Factory, Warehouse } from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { useTheme } from '../../contexts/ThemeContext';
import { BrandLogo } from '../../components/BrandLogo';

export const BrandingPanel: React.FC = React.memo(() => {
  const { t } = useTranslation();
  const { theme } = useTheme();

  const highlights = [
    {
      icon: <PackageCheck className="w-5 h-5 text-[#15548A] dark:text-[#E5E7EB]" />,
      title: t.highlights.lotTracking.title,
      desc: t.highlights.lotTracking.desc,
      code: 'LOT-LEDGER',
    },
    {
      icon: <Factory className="w-5 h-5 text-[#15548A] dark:text-[#E5E7EB]" />,
      title: t.highlights.millingYield.title,
      desc: t.highlights.millingYield.desc,
      code: 'MILL-RUN',
    },
    {
      icon: <Warehouse className="w-5 h-5 text-[#15548A] dark:text-[#E5E7EB]" />,
      title: t.highlights.multiWarehouse.title,
      desc: t.highlights.multiWarehouse.desc,
      code: 'SILO-STOCK',
    },
  ];

  return (
    <aside
      className="hidden lg:flex lg:w-1/2 xl:w-[52%] flex-col justify-between p-10 xl:p-14 bg-[#F7F8F7] dark:bg-[#13161B] border-r border-[#E5E9EF] dark:border-[#2A2F38] relative overflow-hidden select-none transition-colors duration-200"
      aria-label="Brand Overview"
    >
      {/* Subtle architectural background grid for ERP precision */}
      <div
        className="absolute inset-0 pointer-events-none opacity-40 dark:opacity-20"
        style={{
          backgroundImage:
            theme === 'dark'
              ? 'radial-gradient(#4E84B4 0.75px, transparent 0.75px), radial-gradient(#4E84B4 0.75px, #13161B 0.75px)'
              : 'radial-gradient(#15548A 0.75px, transparent 0.75px), radial-gradient(#15548A 0.75px, #F7F8F7 0.75px)',
          backgroundSize: '32px 32px',
          backgroundPosition: '0 0, 16px 16px',
        }}
      />

      {/* Header section with official icon + theme-matched wordmark */}
      <div className="relative z-10">
        <BrandLogo
          alt="DhaanyaOS - Mill Business Management"
          className="p-1.5 bg-white/95 dark:bg-[#15181F] rounded-2xl border border-[#E5E9EF] dark:border-[#2A2F38] shadow-xs"
          imgClassName="h-12 xl:h-14 w-12 xl:w-14 object-contain"
          showWordmark
          wordmark={t.brand.name}
          wordmarkClassName="text-2xl xl:text-[28px] font-black tracking-[-0.03em] text-[#15548A] dark:text-white leading-none select-none"
        />

        <div className="mt-8 max-w-lg">
          <div className="inline-flex items-center gap-2 mb-3">
            <span className="w-6 h-0.5 bg-[#F4B51B] rounded-full" />
            <span className="text-[11px] font-bold tracking-widest text-[#15548A] dark:text-[#E5E7EB] uppercase">
              {t.brand.tagline}
            </span>
          </div>

          <h1 className="text-2xl xl:text-3xl font-extrabold text-[#202B36] dark:text-[#ECEEF2] tracking-tight leading-snug">
            {t.brand.headline}
          </h1>

          <p className="mt-3 text-sm xl:text-base text-[#64748B] dark:text-[#9CA3AF] leading-relaxed">
            {t.brand.description}
          </p>
        </div>
      </div>

      {/* Commodity Workflow Status Cards */}
      <div className="relative z-10 my-8 space-y-3.5 max-w-lg">
        {highlights.map((item, index) => (
          <div
            key={index}
            className="group p-4 bg-white/80 dark:bg-[#181B20]/90 backdrop-blur-xs border border-[#E5E9EF] dark:border-[#2A2F38] rounded-xl shadow-2xs transition-all duration-200 hover:border-[#258DB1]/50 hover:bg-white dark:hover:bg-[#222730]"
          >
            <div className="flex items-start gap-3.5">
              <div className="p-2.5 bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-lg text-[#15548A] dark:text-[#E5E7EB] group-hover:border-[#15548A]/30 dark:group-hover:border-[#258DB1]/40 transition-colors">
                {item.icon}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <h2 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2] tracking-tight">
                    {item.title}
                  </h2>
                  <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 bg-[#F7F8F7] dark:bg-[#13161B] text-[#64748B] dark:text-[#9CA3AF] rounded border border-[#E5E9EF] dark:border-[#2A2F38]">
                    {item.code}
                  </span>
                </div>
                <p className="text-xs text-[#64748B] dark:text-[#9CA3AF] leading-relaxed">
                  {item.desc}
                </p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Footer bar of branding panel */}
      <div className="relative z-10 pt-4 border-t border-[#E5E9EF]/80 dark:border-[#2A2F38]/80 flex items-center justify-between text-xs text-[#64748B] dark:text-[#9CA3AF]">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#F4B51B]" />
          <span className="font-medium text-[#202B36] dark:text-[#ECEEF2]">{t.brand.commoditiesTag}</span>
        </div>
        <span className="font-mono text-[11px] text-[#64748B] dark:text-[#9CA3AF]">ERP • PWA</span>
      </div>
    </aside>
  );
});
