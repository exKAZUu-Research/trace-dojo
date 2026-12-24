import type { ButtonProps } from '@chakra-ui/react';

import { Button } from '@/infrastructures/useClient/chakra';

interface Props extends ButtonProps {
  isSelected?: boolean;
}

/** A button that is part of the answer, which stands out from the page unlike those that only help. */
export const PartButton: React.FC<Props> = ({ isSelected, ...props }) => (
  <Button
    size="sm"
    {...(isSelected
      ? { colorScheme: 'blue', variant: 'solid' }
      : { _hover: { bg: 'blue.50' }, bg: 'white', borderColor: 'blue.400', variant: 'outline' })}
    {...props}
  />
);
