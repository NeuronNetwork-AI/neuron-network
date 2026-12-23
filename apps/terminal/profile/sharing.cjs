"use strict";

const { Cards, momentOf, postFor, sharePage } = require("./card.cjs");

function shareVisits({ site, fonts, visitAt, log }) {
  // A visit, shared: the page a shared link opens and the picture it shows (card.cjs).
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
        image: moment && cards.ready ? `${site}/feed/card/${wallet}/${visit.n}.png` : null,
        moment,
      });
    },
    card: (wallet, n) => {
      const visit = visitAt(wallet, n);
      return visit ? cards.picture(`${wallet}/${visit.n}`, momentOf(visit)) : Promise.resolve(null);
    },
  };
}

module.exports = { shareVisits };
