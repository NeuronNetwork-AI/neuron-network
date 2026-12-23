import { Cards, momentOf, postFor, sharePage } from "./card.ts";
import type { SharedVisit } from "./profiles.ts";

export type SharePost = { path: string; text: string };
export type Sharing = {
  pictures: () => boolean;
  post: (wallet: string) => SharePost | undefined;
  page: (wallet: string, n: number | null) => string;
  card: (wallet: string, n: number) => Promise<Buffer | null>;
};
type SharingParts = { site: string; fonts: string; visitAt: (wallet: string, n?: number | null) => SharedVisit | null; log: (line: string) => void };

export function shareVisits({ site, fonts, visitAt, log }: SharingParts): Sharing {
  // A visit, shared: the page a shared link opens and the picture it shows (card.ts).
  const cards = new Cards({ fonts, log });
  cards.check().catch(() => {});
  return {
    pictures: () => cards.ready,
    // What shares its latest visit, if that visit has a line to show: the link (on this
    // server) and the words the post starts with.
    post: (wallet) => {
      const latest = momentOf(visitAt(wallet));
      return latest ? { path: `/feed/share/${wallet}/${latest.n}`, text: postFor(latest) } : undefined;
    },
    page: (wallet, n) => {
      const visit = visitAt(wallet, n);
      const moment = momentOf(visit);
      return sharePage({
        site,
        to: `/profile/?wallet=${wallet}`,
        url: `${site}/feed/share/${wallet}${visit ? `/${visit.n}` : ""}`,
        image: visit && moment && cards.ready ? `${site}/feed/card/${wallet}/${visit.n}.png` : null,
        moment,
      });
    },
    card: (wallet, n) => {
      const visit = visitAt(wallet, n);
      return visit ? cards.picture(`${wallet}/${visit.n}`, momentOf(visit)) : Promise.resolve(null);
    },
  };
}
