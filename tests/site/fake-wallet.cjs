function fakeWallet({ name = "Testwallet", address = "7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz", refuses = false, signs = (bytes) => bytes, icon } = {}) {
  const asked = [];
  const wallet = {
    name,
    icon,
    asked,
    features: {
      "standard:connect": {
        connect: async (options) => {
          asked.push(options?.silent ? "silent" : "prompt");
          if (refuses) throw new Error("User rejected the request");
          return { accounts: [{ address }] };
        },
      },
      "solana:signMessage": { signMessage: async ({ message }) => [{ signedMessage: signs(message), signature: new Uint8Array([9, 8, 7]) }] },
    },
  };
  return wallet;
}

function announce(page, ...wallets) {
  const detail = (registry) => registry.register(...wallets);
  page.window.dispatchEvent(new page.window.CustomEvent("wallet-standard:register-wallet", { detail }));
}

module.exports = { fakeWallet, announce };
