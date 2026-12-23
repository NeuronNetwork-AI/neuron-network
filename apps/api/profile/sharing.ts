import { drawerWith } from "./drawer.ts";
import { momentOf, postWords } from "./moment.ts";
import { whyNoPictures } from "./picture-files.ts";
import { Pictures } from "./pictures.ts";
import type { Profiles } from "./profiles.ts";
import { sharePage } from "./share-page.ts";

export type SharePost = { path: string; text: string };
export type Sharing = {
  hasPictures: () => boolean;
  post: (wallet: string) => SharePost | undefined;
  page: (wallet: string, turn: number | null) => string;
  picture: (wallet: string, turn: number) => Promise<Buffer | null>;
};
type SharingParts = { site: string; fonts: string; visits: Pick<Profiles, "latestVisit" | "visitAt">; log: (line: string) => void };

export function shareVisits({ site, fonts, visits, log }: SharingParts): Sharing {
  const pictures = new Pictures({ startDrawer: drawerWith(fonts), whyNot: whyNoPictures(fonts), log });
  void pictures.tryOne();

  return {
    hasPictures: () => pictures.canDraw,
    post: (wallet) => {
      const visit = visits.latestVisit(wallet);
      const moment = visit && momentOf(visit);
      return moment ? { path: `/feed/share/${wallet}/${visit.n}`, text: postWords(moment) } : undefined;
    },
    page: (wallet, turn) => {
      const visit = turn === null ? visits.latestVisit(wallet) : visits.visitAt(wallet, turn);
      const moment = visit && momentOf(visit);
      return sharePage({
        site,
        profilePath: `/profile/?wallet=${wallet}`,
        url: `${site}/feed/share/${wallet}${visit ? `/${visit.n}` : ""}`,
        image: moment && pictures.canDraw ? `${site}/feed/card/${wallet}/${visit.n}.png` : null,
        moment,
      });
    },
    picture: async (wallet, turn) => {
      const visit = visits.visitAt(wallet, turn);
      const moment = visit && momentOf(visit);
      return moment ? pictures.picture(`${wallet}/${visit.n}`, moment) : null;
    },
  };
}
