"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

type OtpInputProps = {
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled?: boolean;
  success?: boolean;
};

const OTP_LENGTH = 6;

export function OtpInput({ value, onChange, error, disabled, success }: OtpInputProps) {
  const inputRefs = React.useRef<Array<HTMLInputElement | null>>([]);
  const digits = React.useMemo(() => {
    const arr = value.replace(/\D/g, "").slice(0, OTP_LENGTH).split("");
    while (arr.length < OTP_LENGTH) arr.push("");
    return arr;
  }, [value]);

  const focusIndex = (index: number) => {
    inputRefs.current[index]?.focus();
    inputRefs.current[index]?.select();
  };

  const updateAt = (index: number, char: string) => {
    const next = [...digits];
    next[index] = char;
    onChange(next.join("").replace(/\D/g, "").slice(0, OTP_LENGTH));
  };

  const handleChange = (index: number, text: string) => {
    const cleaned = text.replace(/\D/g, "");
    if (cleaned.length > 1) {
      onChange(cleaned.slice(0, OTP_LENGTH));
      focusIndex(Math.min(cleaned.length, OTP_LENGTH - 1));
      return;
    }
    updateAt(index, cleaned.slice(-1));
    if (cleaned && index < OTP_LENGTH - 1) focusIndex(index + 1);
  };

  const handleKeyDown = (index: number, key: string) => {
    if (key === "Backspace" && !digits[index] && index > 0) {
      updateAt(index - 1, "");
      focusIndex(index - 1);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, OTP_LENGTH);
    if (!pasted) return;
    onChange(pasted);
    focusIndex(Math.min(pasted.length, OTP_LENGTH - 1));
  };

  return (
    <div className="grid gap-3">
      <motion.div
        className="flex justify-center gap-2 sm:gap-2.5"
        onPaste={handlePaste}
        animate={error ? { x: [0, -7, 7, -5, 5, 0] } : { x: 0 }}
        transition={{ duration: 0.38 }}
      >
        {digits.map((digit, index) => (
          <input
            key={index}
            ref={(el) => {
              inputRefs.current[index] = el;
            }}
            type="text"
            inputMode="numeric"
            autoComplete={index === 0 ? "one-time-code" : "off"}
            maxLength={index === 0 ? OTP_LENGTH : 1}
            value={digit}
            disabled={disabled}
            autoFocus={index === 0}
            aria-label={`Digit ${index + 1} of ${OTP_LENGTH}`}
            className={cn(
              "h-12 w-10 rounded-2xl border bg-slate-50/90 text-center text-lg font-semibold tabular-nums outline-none transition-all duration-200 sm:h-14 sm:w-12",
              "dark:bg-white/[0.04] dark:text-white",
              error
                ? "border-red-400/80"
                : success
                  ? "border-emerald-400/80 bg-emerald-50/80 dark:bg-emerald-400/10"
                  : "border-slate-200/90 focus:border-primary focus:ring-2 focus:ring-primary/15 dark:border-white/10",
              digit && !error && !success && "border-primary/35 bg-white dark:bg-white/[0.07]"
            )}
            onChange={(e) => handleChange(index, e.target.value)}
            onKeyDown={(e) => handleKeyDown(index, e.key)}
          />
        ))}
      </motion.div>
      {error ? <p className="text-center text-xs text-red-600 dark:text-red-400">{error}</p> : null}
    </div>
  );
}
