import React, { useMemo } from 'react';
import type { Action } from '../../../../store/reducer';
import type { Project } from '../../../../types';
import { starterPayProfiles } from '../../../../lib/payProfiles';
import { PayAgreementsModal } from './PayAgreementsModal';
import { PayProfilesModal } from './PayProfilesModal';

export type PaySection = 'agreements' | 'profiles';

export function ProductionPaySettings({ section, project, dispatch, locked, onClose }: {
  section: PaySection;
  project: Project;
  dispatch: React.Dispatch<Action>;
  locked: boolean;
  onClose: () => void;
}) {
  const settings = useMemo(
    () => project.productionInfo?.paySettings ?? { profiles: starterPayProfiles() },
    [project.productionInfo?.paySettings],
  );
  const props = {
    settings, locked, onClose,
    onChange: (payload: typeof settings) => dispatch({ type: 'SET_PAY_SETTINGS', payload }),
  };
  return section === 'agreements'
    ? <PayAgreementsModal project={project} {...props} />
    : <PayProfilesModal {...props} />;
}
