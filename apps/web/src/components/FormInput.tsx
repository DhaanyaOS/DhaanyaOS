import React from 'react';
import { AlertCircle } from 'lucide-react';

interface FormInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: string;
  error?: string;
  leftIcon?: React.ReactNode;
  rightAction?: React.ReactNode;
}

export const FormInput: React.FC<FormInputProps> = ({
  id,
  label,
  error,
  leftIcon,
  rightAction,
  className = '',
  disabled,
  ...props
}) => {
  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-1.5">
        <label
          htmlFor={id}
          className="block text-xs font-semibold uppercase tracking-wider text-[#202B36] dark:text-[#F3F4F6]"
        >
          {label}
        </label>
      </div>

      <div className="relative rounded-lg shadow-2xs">
        {leftIcon && (
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#64748B] dark:text-[#AAB5C2]">
            {leftIcon}
          </div>
        )}

        <input
          id={id}
          disabled={disabled}
          className={`block w-full rounded-lg text-sm font-medium transition-colors duration-150 bg-white dark:bg-[#182334] placeholder-[#64748B]/60 dark:placeholder-[#AAB5C2]/50 text-[#202B36] dark:text-[#F3F4F6] border ${
            error
              ? 'border-red-400 dark:border-red-500 focus:border-red-500 focus:ring-2 focus:ring-red-200 dark:focus:ring-red-900/40'
              : 'border-[#E5E9EF] dark:border-[#374151] focus:border-[#15548A] dark:focus:border-[#258DB1] focus:ring-2 focus:ring-[#15548A]/15 dark:focus:ring-[#258DB1]/20'
          } ${leftIcon ? 'pl-9' : 'pl-3.5'} ${
            rightAction ? 'pr-11' : 'pr-3.5'
          } py-2.5 focus:outline-hidden disabled:bg-[#F7F8F7] dark:disabled:bg-[#111827] disabled:text-[#64748B] dark:disabled:text-[#64748B] disabled:cursor-not-allowed ${className}`}
          {...props}
        />

        {rightAction && (
          <div className="absolute inset-y-0 right-0 pr-2 flex items-center">
            {rightAction}
          </div>
        )}
      </div>

      {error && (
        <div className="flex items-center gap-1.5 mt-1.5 text-xs text-red-600 dark:text-red-400 font-medium">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 text-red-500 dark:text-red-400" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
};
