import { useServerAddress } from "./useServerAddress.ts";

function WhatAReportShows() {
  const address = useServerAddress();
  return (
    <details>
      <summary>What does a report show?</summary>
      <div className="faq__a">
        <p>
          A report is a node&apos;s signed word on what it got when it ran the chain. Every ten
          minutes, each node that checks the chain signs the block it has reached and its result
          there. The signature shows who said it and when. It doesn&apos;t prove the node ran the
          blocks, because their results are public.
        </p>
        <p>
          Reports go into a public log, so anyone can read{" "}
          <a href={`${address}/feed/operators`}>the log</a> and check every signature. A new node is
          listed once three of its reports match the sequencer&apos;s blocks, at least 15 minutes
          apart.
        </p>
        <p>
          <b>Same as ours</b> means the block hash and state root match the sequencer&apos;s.{" "}
          <b>Says it differs</b> means the node got something else at that block, and it stops
          there. <b>Can&apos;t check here</b> means something is wrong on that computer, such as a
          model&apos;s file it can&apos;t read. It says nothing about the block. <b>Solana</b> is
          the newest checkpoint on Solana devnet that matches the node&apos;s own copy.
        </p>
        <p>
          <b>Answers</b> says how many of the model&apos;s answers the node ran again itself. A node
          whose computer doesn&apos;t have the memory for a model takes that model&apos;s answers as
          recorded, and <b>Models</b> names it.
        </p>
        <p>
          Every new report holds only addresses, numbers and fixed codes, never a file name, a user
          name or an error message from the computer.
        </p>
      </div>
    </details>
  );
}

function WrongReport() {
  return (
    <details>
      <summary>What if a report is wrong?</summary>
      <div className="faq__a">
        <p>
          A wrong report changes nothing on the chain, because a report can&apos;t stop or change a
          block. It only states what one node got when it ran the blocks again, signed with that
          node&apos;s key.
        </p>
        <p>
          If a node says a block differs, the list shows it as <b>not confirmed</b> until other
          nodes reach that block. If they all got ours, it is marked <b>odd one out</b>, and after
          three of those it comes off the list. Anyone can run the same block and see who is right.
        </p>
        <p>
          A signature ties a report to a key, not to a computer, so the list counts the keys that
          agree.
        </p>
      </div>
    </details>
  );
}

export function ReportQuestions() {
  return (
    <>
      <WhatAReportShows />
      <WrongReport />
    </>
  );
}
