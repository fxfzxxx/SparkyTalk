import { toStays, type Site, type VisitRow } from '@sparkytalk/shared';

import { outbox } from '@/lib/data';
import { currentPosition } from '@/lib/geofence';

/** A rough GPS fix would put the site in the wrong street. */
const GOOD_FIX_M = 50;

type Place = Pick<Site, 'id' | 'displayName' | 'location'>;

/** "我到了": records the arrival and, for a site that isn't on the map yet, where it is. */
export async function checkIn(site: Place) {
  const at = new Date();
  const here = await currentPosition();
  const location = here && { lat: here.lat, lng: here.lng };
  outbox.add({ kind: 'visit', siteId: site.id, siteName: site.displayName, type: 'manual_checkin', location }, at);
  if (location && !site.location && here.accuracyM !== null && here.accuracyM <= GOOD_FIX_M) {
    outbox.add({ kind: 'location', siteId: site.id, input: { location, geofence: null, source: 'onsite' } });
  }
}

export function checkOut(site: { id: string; displayName: string }) {
  outbox.add({ kind: 'visit', siteId: site.id, siteName: site.displayName, type: 'manual_checkout', location: null });
}

/** Today's stays, and the one that is still going on. */
export function staysOf(visits: VisitRow[]) {
  const stays = toStays(visits);
  const last = stays.at(-1);
  return { stays, current: last && last.end === null ? last : null };
}

/** "7:42" minutes → "2 小时 10 分" */
export function duration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} 分钟`;
  return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
}
