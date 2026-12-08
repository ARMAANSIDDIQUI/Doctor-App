/* eslint-disable react/prop-types */
import { Loader2 } from "lucide-react";

const SIZE_CLASSES = {
  sm: "h-4 w-4",
  md: "h-6 w-6",
  lg: "h-8 w-8",
};

/**
 * Reusable loading indicator with definite status message across page, section, and inline/button contexts.
 */
const Loader = ({
  message = "Loading...",
  variant = "section",
  size = "md",
  light = false,
  className = "",
}) => {
  const spinnerSize = SIZE_CLASSES[size] || SIZE_CLASSES.md;
  const spinnerColor = light
    ? "text-white"
    : "text-indigo-600 dark:text-amber-400";
  const textColor = light
    ? "text-white"
    : "text-slate-600 dark:text-slate-300";

  if (variant === "inline") {
    return (
      <span className={`inline-flex items-center justify-center gap-2 ${className}`}>
        <Loader2 className={`${spinnerSize} ${spinnerColor} animate-spin shrink-0`} />
        {message && <span className={`font-semibold ${textColor}`}>{message}</span>}
      </span>
    );
  }

  if (variant === "page") {
    return (
      <div
        className={`min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900 mt-16 px-4 transition-colors ${className}`}
      >
        <div className="flex items-center gap-3 bg-white dark:bg-slate-800 px-6 py-4 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-md">
          <Loader2 className="h-5 w-5 text-indigo-600 dark:text-amber-400 animate-spin shrink-0" />
          <span className="text-slate-700 dark:text-slate-200 font-semibold text-sm">
            {message}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`py-10 flex flex-col items-center justify-center gap-3 text-center ${className}`}
    >
      <Loader2 className={`${spinnerSize} ${spinnerColor} animate-spin shrink-0`} />
      {message && (
        <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
          {message}
        </span>
      )}
    </div>
  );
};

export default Loader;
