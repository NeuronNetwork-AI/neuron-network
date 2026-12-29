import { documented, typed } from "../../contract/index.ts";
import type { Feature } from "../../contract/index.ts";
import { clientOf } from "../../http/index.ts";
import { refuseSignIn, SignInPosted } from "../../wallet-gate/index.ts";
import { MachinesSignInAnswers, PassPosted, SignOutAnswers } from "../schemas.ts";
import type { OpenLendingParts } from "./routes.ts";
import { slowDown } from "./slow-down.ts";

const SIGN_IN_CALLS = 5;

export function signInRoutes({ allowed, lending: { signIns } }: OpenLendingParts): Feature {
  return async (app) => {
    typed(app).post("/feed/operators/sign-in", {
      schema: { summary: "A wallet's sign-in to see its machines, in two steps", body: documented(SignInPosted), response: MachinesSignInAnswers },
      onRequest: slowDown(allowed, SIGN_IN_CALLS),
      errorHandler: (error, _request, reply) => refuseSignIn(error, reply),
    }, async ({ body, raw }) => {
      if (body["signature"] === undefined) return signIns.prepare(body["wallet"]);
      return signIns.signIn(body, clientOf(raw));
    });

    typed(app).post("/feed/operators/sign-out", {
      schema: { summary: "Ends every sign-in of the wallet that holds this pass", body: documented(PassPosted), response: SignOutAnswers },
      onRequest: slowDown(allowed, SIGN_IN_CALLS),
      errorHandler: (error, _request, reply) => refuseSignIn(error, reply),
    }, async ({ body }) => {
      signIns.signOut(body["pass"]);
      return { signedOut: true as const };
    });
  };
}
