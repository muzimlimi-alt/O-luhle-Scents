import { useEffect, useState } from 'react';
import { FormField } from './FormField';

export const BADGE_OPTIONS = [
  { value: '', label: 'Auto (based on sales & recency)' },
  { value: 'NEW', label: 'New' },
  { value: 'BESTSELLER', label: 'Bestseller' },
  { value: 'POPULAR', label: 'Popular' },
  { value: 'LIMITED', label: 'Limited' },
  { value: 'EXCLUSIVE', label: 'Exclusive' },
  { value: 'SALE', label: 'Sale' },
  { value: 'BACK IN STOCK', label: 'Back in Stock' },
];
const CUSTOM = '__custom__';

// Older products saved badges like "Bestseller"; match presets case-insensitively.
const presetFor = (v) => BADGE_OPTIONS.find((o) => o.value === String(v || '').toUpperCase());

/**
 * Card badge picker: Auto, a preset, or custom text.
 * FormField wraps exactly one control, so the custom text box is its own field.
 * resetKey: change it (e.g. the product id) to drop custom mode for a new product.
 */
export function BadgeField({ value, onChange, idPrefix, hint, resetKey }) {
  const isCustomValue = !!value && !presetFor(value);
  const [customMode, setCustomMode] = useState(isCustomValue);

  useEffect(() => { setCustomMode(!!value && !presetFor(value)); }, [resetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const showCustom = customMode || isCustomValue;
  const selectValue = showCustom ? CUSTOM : (presetFor(value)?.value ?? '');

  return (
    <>
      <FormField label="Card badge" id={`${idPrefix}-badge`} hint={hint}>
        <select
          id={`${idPrefix}-badge`}
          value={selectValue}
          onChange={(e) => {
            const v = e.target.value;
            if (v === CUSTOM) {
              setCustomMode(true);
              if (!isCustomValue) onChange('');
            } else {
              setCustomMode(false);
              onChange(v);
            }
          }}
        >
          {BADGE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          <option value={CUSTOM}>+ Custom badge...</option>
        </select>
      </FormField>
      {showCustom && (
        <FormField label="Custom badge text" id={`${idPrefix}-badge-custom`} hint="Up to 20 characters. Leave empty for Auto.">
          <input
            id={`${idPrefix}-badge-custom`}
            type="text"
            value={value || ''}
            onChange={(e) => onChange(e.target.value)}
            maxLength={20}
            autoFocus={customMode && !value}
          />
        </FormField>
      )}
    </>
  );
}

export default BadgeField;
