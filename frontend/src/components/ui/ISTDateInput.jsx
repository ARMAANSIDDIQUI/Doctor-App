/* eslint-disable react/prop-types */
import { useState, useEffect, useRef } from "react";
import { Calendar } from "lucide-react";
import { Input } from "@/components/ui/input";
import { formatDateDDMMYYYY, parseDDMMYYYYToISO } from "@/lib/dateUtils";

/**
 * Date input that always displays and accepts DD/MM/YYYY while storing/emitting
 * canonical YYYY-MM-DD values and offering a native calendar picker button.
 */
const ISTDateInput = ({
  id,
  value = "",
  onChange,
  className = "",
  placeholder = "dd/mm/yyyy",
  invalid = false,
}) => {
  const [textValue, setTextValue] = useState(() =>
    value ? formatDateDDMMYYYY(value) : ""
  );
  const nativeDateRef = useRef(null);

  useEffect(() => {
    if (!value) {
      setTextValue("");
    } else {
      const formatted = formatDateDDMMYYYY(value);
      setTextValue(formatted === "N/A" ? "" : formatted);
    }
  }, [value]);

  const handleTextChange = (e) => {
    let raw = e.target.value.replace(/[^\d/]/g, "");
    if (raw.length > 10) {
      raw = raw.slice(0, 10);
    }
    setTextValue(raw);

    if (raw === "") {
      onChange?.("");
      return;
    }

    const iso = parseDDMMYYYYToISO(raw);
    if (iso) {
      onChange?.(iso);
    }
  };

  const handleBlur = () => {
    if (textValue === "") {
      if (value) onChange?.("");
      return;
    }
    const iso = parseDDMMYYYYToISO(textValue);
    if (iso) {
      if (iso !== value) onChange?.(iso);
      setTextValue(formatDateDDMMYYYY(iso));
    } else {
      setTextValue(value ? formatDateDDMMYYYY(value) : "");
    }
  };

  const openPicker = () => {
    const picker = nativeDateRef.current;
    if (!picker) return;
    if (typeof picker.showPicker === "function") {
      picker.showPicker();
    } else {
      picker.focus();
      picker.click();
    }
  };

  return (
    <div className="relative w-full">
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        maxLength={10}
        placeholder={placeholder}
        value={textValue}
        onChange={handleTextChange}
        onBlur={handleBlur}
        className={`pr-8 ${
          invalid
            ? "border-rose-500 dark:border-rose-500 focus-visible:ring-rose-500"
            : ""
        } ${className}`}
      />
      <input
        ref={nativeDateRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value || ""}
        onChange={(e) => onChange?.(e.target.value)}
        className="sr-only"
      />
      <button
        type="button"
        onClick={openPicker}
        title="Pick date"
        className="absolute inset-y-0 right-1.5 flex items-center px-1 text-slate-400 hover:text-indigo-600 dark:hover:text-amber-400 transition-colors"
      >
        <Calendar className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};

export default ISTDateInput;
