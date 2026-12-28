const JOBS = [
  {
    name: "Write answers",
    needs: "Needs a graphics card.",
    work: "Your card runs the language model, and another machine checks every answer before it goes into a block.",
  },
  {
    name: "Check the chain",
    needs: "Any computer can do it.",
    work: "Your computer keeps a copy of the chain, runs every block again and signs a report of its results.",
  },
];

export function WhoRuns() {
  return (
    <section className="jobs" aria-labelledby="who-h">
      <h2 id="who-h">Two jobs to choose from</h2>
      <ul className="jobs__list">
        {JOBS.map(({ name, needs, work }) => (
          <li key={name}>
            <h3>{name}</h3>
            <p>
              <b>{needs}</b> {work}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
