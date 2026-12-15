import React from 'react';

/** Wraps the manager sidebar. Wide screens show it inline; narrow screens
 *  collapse it into an overlay drawer with a dismissing backdrop (roadmap 434). */
export default function ManagerSidebarFrame({
  narrow,
  open,
  onClose,
  children,
}: {
  narrow: boolean;
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  if (!narrow) return <>{children}</>;
  if (!open) return null;
  return (
    <>
      <div
        className="absolute inset-0 z-30 bg-black/25"
        aria-hidden="true"
        data-manager-sidebar-backdrop=""
        onClick={onClose}
      />
      <div
        className="absolute inset-y-0 left-0 z-40 flex shadow-2xl"
        data-manager-sidebar-drawer=""
        style={{ width: 'clamp(280px, 82vw, 320px)', maxWidth: '100%' }}
      >
        {children}
      </div>
    </>
  );
}
