import { Select } from '@/infrastructures/useClient/chakra';

interface Props<T extends string> {
  label: string;
  options: readonly T[];
  labels: Readonly<Record<T, string>>;
  value: T | undefined;
  /** Shown while no option is picked. */
  placeholder?: string;
  onChange: (value: T) => void;
}

/** Picks one of fixed options, each shown with its label. */
export const ChoiceSelect = <T extends string>({
  label,
  options,
  labels,
  value,
  placeholder,
  onChange,
}: Props<T>): React.ReactElement => (
  <Select
    aria-label={label}
    bg="white"
    placeholder={value === undefined ? placeholder : undefined}
    size="sm"
    value={value ?? ''}
    w="auto"
    onChange={(event) => {
      const option = options.find((candidate) => candidate === event.target.value);
      if (option) onChange(option);
    }}
  >
    {options.map((option) => (
      <option key={option} value={option}>
        {labels[option]}
      </option>
    ))}
  </Select>
);
