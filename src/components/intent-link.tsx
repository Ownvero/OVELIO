'use client';

import Link from 'next/link';
import { useState, type ComponentProps } from 'react';

// A directory or pipeline can expose hundreds of destinations at once. Keep ordinary links
// and Next navigation, but let only the destination under the pointer or keyboard start warming.
export default function IntentLink({ prefetch, onMouseEnter, onFocus, ...props }: ComponentProps<typeof Link>) {
  const [interested, setInterested] = useState(false);
  return <Link {...props} prefetch={prefetch === undefined ? (interested ? null : false) : prefetch}
    onMouseEnter={event => { onMouseEnter?.(event); if (!event.defaultPrevented) setInterested(true); }}
    onFocus={event => { onFocus?.(event); if (!event.defaultPrevented) setInterested(true); }} />;
}
