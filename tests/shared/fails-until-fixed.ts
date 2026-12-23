async function failedCheck<Given extends unknown[]>(body: (...given: Given) => unknown, given: Given): Promise<Error | null> {
  try {
    await body(...given);
    return null;
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "AssertionError") throw error;
    return error;
  }
}

export function failsUntilFixed<Given extends unknown[]>(bug: string, body: (...given: Given) => unknown): (...given: Given) => Promise<void> {
  return async (...given) => {
    const failure = await failedCheck(body, given);
    if (!failure) throw new Error(`fixed: "${bug}". Take failsUntilFixed off this test so it holds the right behaviour from now on.`);
  };
}
