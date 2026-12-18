import { Select } from '@/infrastructures/useClient/chakra';

interface Props<T extends string> {
  label: string;
  options: readonly T[];
  labels: Readonly<Record<T, string>>;
  value: T;
  onChange: (value: T) => void;
}

/** Picks one of fixed options, each shown with its label. */
export const ChoiceSelect = <T extends string>({
  label,
  options,
  labels,
  value,
  onChange,
}: Props<T>): React.ReactElement => (
  <Select
    aria-label={label}
    bg="white"
    size="sm"
    value={value}
    w="auto"
    onChange={(event) => onChange(options.find((option) => option === event.target.value) ?? value)}
  >
    {options.map((option) => (
      <option key={option} value={option}>
        {labels[option]}
      </option>
    ))}
  </Select>
);
