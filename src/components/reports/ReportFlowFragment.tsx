import React from 'react';

/** Dedicated ref host for measured, already-sanitized DOM fragments (item 386).
 *  React manages only the empty wrapper; the callback ref replaces its own
 *  children with deep clones of the detached template nodes per mount. */
const ReportFlowFragment: React.FC<{ nodes: Node[] }> = ({ nodes }) => {
  const attach = React.useCallback((host: HTMLDivElement | null) => {
    if (!host) return;
    host.replaceChildren(...(nodes.length ? nodes.map(n => n.cloneNode(true)) : [host.ownerDocument.createTextNode('\u00A0')]));
  }, [nodes]);
  return <div ref={attach} className="report-flow-fragment" />;
};

export default ReportFlowFragment;
