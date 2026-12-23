import React from 'react';
import { Ellipsis } from 'lucide-react';
import Button, { type ButtonProps } from './Button';

/** Keep the overflow anchor fixed while the menu opens and closes. */
export default function ToolbarMoreButton({
  'aria-label': label = 'More', title = label, ...props
}: Omit<ButtonProps, 'children' | 'icon' | 'collapse' | 'revealOnHover'>) {
  return (
    <Button {...props} data-toolbar-more="" iconOnly aria-label={label} title={title}>
      <Ellipsis aria-hidden="true" className="size-4" />
    </Button>
  );
}
