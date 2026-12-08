import type { ClientLocationResponse } from '@/services/search.service';

import './index.scss';

type Props = {
  client: ClientLocationResponse;
};

// A client pick-list row: name and number as LEXIS shows them, then the location
// code, name and city that tell one client's locations apart.
const ClientLocationOption = ({ client }: Props) => {
  const place = [client.city, client.province].filter(Boolean).join(', ');
  const location = [`Location ${client.clientLocnCode}`, client.clientLocnName, place].filter(Boolean).join(' · ');
  return (
    <span className="client-location-option">
      <span className="client-location-option__client">
        {client.clientName} · {client.clientNumber}
      </span>{' '}
      <span className="client-location-option__location">{location}</span>
    </span>
  );
};

export default ClientLocationOption;
