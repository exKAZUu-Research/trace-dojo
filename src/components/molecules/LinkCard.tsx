import { NextLinkWithoutPrefetch } from '@/components/atoms/NextLinkWithoutPrefetch';
import { Card, Heading, LinkBox, LinkOverlay, VStack } from '@/infrastructures/useClient/chakra';

interface Props {
  title: string;
  href: string;
  children?: React.ReactNode;
}

/** A card that is a link as a whole. */
export const LinkCard: React.FC<Props> = ({ title, href, children }) => (
  <LinkBox _hover={{ shadow: 'md' }} as={Card} p={6} transitionDuration="normal" transitionProperty="box-shadow">
    <VStack align="stretch" spacing={2}>
      <Heading as="h3" size="md">
        <LinkOverlay passHref as={NextLinkWithoutPrefetch} href={href}>
          {title}
        </LinkOverlay>
      </Heading>
      {children}
    </VStack>
  </LinkBox>
);
