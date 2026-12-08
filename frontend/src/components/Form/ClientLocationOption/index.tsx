import type { ClientLocationResponse } from '@/services/search.service';

import './index.scss';

type Props = {
  client: ClientLocationResponse;
  /** A list of one client's locations leaves out the name and number every row would repeat. */
  showClientNameAndNumber?: boolean;
};

// A client pick-list row: name and number as LEXIS shows them, then the location
// code, name and place that tell one client's locations apart.
const ClientLocationOption = ({ client, showClientNameAndNumber = true }: Props) => {
  const place = [client.city, client.province].filter(Boolean).join(', ');
  const location = [`Location ${client.clientLocnCode}`, client.clientLocnName].filter(Boolean).join(' · ');
  const [primaryLine, secondaryLine] = showClientNameAndNumber
    ? [`${client.clientName} · ${client.clientNumber}`, [location, place].filter(Boolean).join(' · ')]
    : [location, place];
  return (
    <span className="client-location-option">
      <span className="client-location-option__primary">{primaryLine}</span>
      {secondaryLine && (
        <>
          {' '}
          <span className="client-location-option__secondary">{secondaryLine}</span>
        </>
      )}
    </span>
  );
};

export default ClientLocationOption;
