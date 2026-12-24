import { ReactNode } from 'react';
import { SMART_PROPERTIES_PAD } from './smartPropertiesPad';

/**
 * Reusable Smart Properties Limited letterhead frame matching `Pad-Smart Properties-1.doc`.
 * Toggle `plain` to hide the pad header/footer for raw accounting views.
 */
export function LetterheadPreview({
  plain = false,
  children,
}: {
  plain?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`spl-pad-sheet ${plain ? 'plain' : ''}`}>
      {!plain && (
        <header className="spl-pad-head">
          <div className="spl-pad-head-row">
            <img src={SMART_PROPERTIES_PAD.logoSrc} alt={SMART_PROPERTIES_PAD.companyName} className="spl-pad-logo" />
            <div>
              <div className="spl-pad-company">{SMART_PROPERTIES_PAD.companyName}</div>
              <div className="spl-pad-tagline">{SMART_PROPERTIES_PAD.tagline}</div>
            </div>
          </div>
          <div className="spl-pad-divider" />
        </header>
      )}
      <div className="spl-pad-body">{children}</div>
      {!plain && (
        <footer className="spl-pad-foot">
          <div>{SMART_PROPERTIES_PAD.footerLine1}</div>
          <div>{SMART_PROPERTIES_PAD.footerLine2}</div>
        </footer>
      )}
    </div>
  );
}
