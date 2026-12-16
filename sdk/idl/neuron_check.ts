/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/neuron_check.json`.
 */
export type NeuronCheck = {
  "address": "7ih4Mk7A2waGDDDCLMhBRVW3qv4pBqMybYzYiTfoXzsN",
  "metadata": {
    "name": "neuronCheck",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Neuron Network: a check a wallet adds to its own transactions, enforced on Solana"
  },
  "instructions": [
    {
      "name": "addContact",
      "docs": [
        "Authority saves a contact. Addresses that look like it will be refused."
      ],
      "discriminator": [
        184,
        47,
        126,
        40,
        45,
        107,
        85,
        172
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "rules"
          ]
        },
        {
          "name": "rules",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "contact",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "begin",
      "docs": [
        "The check's first step, before everything else in the transaction."
      ],
      "discriminator": [
        35,
        150,
        31,
        42,
        98,
        141,
        116,
        108
      ],
      "accounts": [
        {
          "name": "wallet",
          "docs": [
            "The wallet the transaction spends from."
          ],
          "signer": true,
          "relations": [
            "rules"
          ]
        },
        {
          "name": "rules",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  117,
                  108,
                  101,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "wallet"
              }
            ]
          }
        },
        {
          "name": "instructions",
          "docs": [
            "The transaction's own instructions."
          ],
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "record",
          "docs": [
            "Where the wallet's record is, whether or not it keeps one, so a transaction can't",
            "leave the judge out. If the wallet keeps a record, the judge reads the transaction."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  99,
                  111,
                  114,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "wallet"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "beginConfirmed",
      "docs": [
        "The first step for a transaction the owner confirmed after the judge asked. The rules'",
        "authority signs it too, if that is a key other than the wallet's."
      ],
      "discriminator": [
        80,
        210,
        141,
        116,
        76,
        220,
        179,
        34
      ],
      "accounts": [
        {
          "name": "wallet",
          "docs": [
            "The wallet the transaction spends from."
          ],
          "signer": true,
          "relations": [
            "rules"
          ]
        },
        {
          "name": "rules",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  117,
                  108,
                  101,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "wallet"
              }
            ]
          }
        },
        {
          "name": "instructions",
          "docs": [
            "The transaction's own instructions."
          ],
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "record",
          "docs": [
            "Where the wallet's record is, whether or not it keeps one, so a transaction can't",
            "leave the judge out. If the wallet keeps a record, the judge reads the transaction."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  99,
                  111,
                  114,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "wallet"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "closeRecord",
      "docs": [
        "Authority closes the record and gets the rent back. The judge stops."
      ],
      "discriminator": [
        111,
        192,
        122,
        188,
        38,
        234,
        242,
        249
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "rules"
          ]
        },
        {
          "name": "rules"
        },
        {
          "name": "record",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  99,
                  111,
                  114,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "rules.wallet",
                "account": "walletRules"
              }
            ]
          }
        },
        {
          "name": "recipient",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "closeRules",
      "docs": [
        "Authority closes the rules and gets the rent back."
      ],
      "discriminator": [
        21,
        128,
        118,
        128,
        216,
        83,
        134,
        207
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "rules"
          ]
        },
        {
          "name": "rules",
          "writable": true
        },
        {
          "name": "recipient",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "end",
      "docs": [
        "The check's last step. It fails, and the transaction with it, if a rule was broken."
      ],
      "discriminator": [
        180,
        160,
        249,
        217,
        194,
        121,
        70,
        16
      ],
      "accounts": [
        {
          "name": "wallet",
          "docs": [
            "The wallet being checked. It signed `begin`."
          ],
          "relations": [
            "rules"
          ]
        },
        {
          "name": "rules",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  117,
                  108,
                  101,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "wallet"
              }
            ]
          }
        },
        {
          "name": "instructions",
          "docs": [
            "The transaction's own instructions."
          ],
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "record",
          "docs": [
            "Where the wallet's record is, as `begin` was given it.",
            "(its own seeds check, done once). It is read as a record only if this program owns it."
          ],
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "initRecord",
      "docs": [
        "Wallet starts keeping a record of its checked transactions, and the judge reads each",
        "one (`judge::STRICT` or `judge::FEWER_ASKS`)."
      ],
      "discriminator": [
        222,
        131,
        107,
        128,
        18,
        146,
        125,
        43
      ],
      "accounts": [
        {
          "name": "wallet",
          "signer": true,
          "relations": [
            "rules"
          ]
        },
        {
          "name": "payer",
          "docs": [
            "Pays the record's rent (the wallet itself, or anyone for it)."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "rules",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  117,
                  108,
                  101,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "wallet"
              }
            ]
          }
        },
        {
          "name": "record",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  99,
                  111,
                  114,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "wallet"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "mode",
          "type": "u8"
        }
      ]
    },
    {
      "name": "initRules",
      "docs": [
        "Wallet makes its rules: who may change them, how long a period is, and how much SOL",
        "may leave in one."
      ],
      "discriminator": [
        21,
        127,
        246,
        37,
        36,
        140,
        232,
        50
      ],
      "accounts": [
        {
          "name": "wallet",
          "docs": [
            "The wallet the rules are for."
          ],
          "signer": true
        },
        {
          "name": "payer",
          "docs": [
            "Pays the rules account's rent (the wallet itself, or anyone for it)."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "rules",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  117,
                  108,
                  101,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "wallet"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "authority",
          "type": "pubkey"
        },
        {
          "name": "periodSeconds",
          "type": "i64"
        },
        {
          "name": "solLimit",
          "type": "u64"
        }
      ]
    },
    {
      "name": "removeContact",
      "docs": [
        "Authority removes a contact."
      ],
      "discriminator": [
        2,
        132,
        185,
        93,
        96,
        119,
        186,
        89
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "rules"
          ]
        },
        {
          "name": "rules",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "contact",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "setAuthority",
      "docs": [
        "Authority hands the rules to another key."
      ],
      "discriminator": [
        133,
        250,
        37,
        21,
        110,
        163,
        26,
        121
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "rules"
          ]
        },
        {
          "name": "rules",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "authority",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "setLimits",
      "docs": [
        "Authority changes the period and the SOL limit."
      ],
      "discriminator": [
        207,
        50,
        250,
        67,
        211,
        33,
        70,
        91
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "rules"
          ]
        },
        {
          "name": "rules",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "periodSeconds",
          "type": "i64"
        },
        {
          "name": "solLimit",
          "type": "u64"
        }
      ]
    },
    {
      "name": "setRecordMode",
      "docs": [
        "Authority changes which answers the judge gives."
      ],
      "discriminator": [
        194,
        115,
        173,
        236,
        131,
        95,
        9,
        143
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "rules"
          ]
        },
        {
          "name": "rules"
        },
        {
          "name": "record",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  101,
                  99,
                  111,
                  114,
                  100
                ]
              },
              {
                "kind": "account",
                "path": "rules.wallet",
                "account": "walletRules"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "mode",
          "type": "u8"
        }
      ]
    },
    {
      "name": "setTokenLimit",
      "docs": [
        "Authority sets how much of a token may leave in a period, or takes the token off the list."
      ],
      "discriminator": [
        216,
        80,
        182,
        245,
        223,
        87,
        77,
        53
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true,
          "relations": [
            "rules"
          ]
        },
        {
          "name": "rules",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "mint",
          "type": "pubkey"
        },
        {
          "name": "limit",
          "type": {
            "option": "u64"
          }
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "walletRecord",
      "discriminator": [
        146,
        10,
        246,
        18,
        155,
        66,
        81,
        49
      ]
    },
    {
      "name": "walletRules",
      "discriminator": [
        50,
        151,
        8,
        53,
        7,
        207,
        166,
        119
      ]
    }
  ],
  "events": [
    {
      "name": "checked",
      "discriminator": [
        104,
        222,
        171,
        109,
        20,
        227,
        82,
        102
      ]
    },
    {
      "name": "judged",
      "discriminator": [
        173,
        105,
        164,
        5,
        122,
        160,
        163,
        232
      ]
    },
    {
      "name": "recordChanged",
      "discriminator": [
        102,
        255,
        50,
        79,
        141,
        238,
        163,
        118
      ]
    },
    {
      "name": "rulesChanged",
      "discriminator": [
        246,
        127,
        52,
        2,
        91,
        27,
        175,
        157
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "notFirst",
      "msg": "The check has to come before everything else in the transaction"
    },
    {
      "code": 6001,
      "name": "noEnd",
      "msg": "The transaction has to finish with the check's closing step for this wallet"
    },
    {
      "code": 6002,
      "name": "notLast",
      "msg": "The check's closing step has to be the last instruction"
    },
    {
      "code": 6003,
      "name": "notTopLevel",
      "msg": "The check can't be called by another program"
    },
    {
      "code": 6004,
      "name": "alreadyBegun",
      "msg": "This transaction is already being checked"
    },
    {
      "code": 6005,
      "name": "notBegun",
      "msg": "The check's closing step has nothing to close: the check never began"
    },
    {
      "code": 6006,
      "name": "rulesLocked",
      "msg": "A checked transaction can't use this program for anything else, and rules can't change inside one"
    },
    {
      "code": 6007,
      "name": "accountNotListed",
      "msg": "An account this transaction can change wasn't shown to the check"
    },
    {
      "code": 6008,
      "name": "tooManyAccounts",
      "msg": "This transaction can change more of the wallet's token accounts than one check covers"
    },
    {
      "code": 6009,
      "name": "controlHandedOver",
      "msg": "This transaction would hand control of the wallet or one of its token accounts to someone else"
    },
    {
      "code": 6010,
      "name": "delegateAdded",
      "msg": "This transaction would let someone else spend from one of the wallet's token accounts"
    },
    {
      "code": 6011,
      "name": "overLimit",
      "msg": "More would leave the wallet than its limit for this period allows"
    },
    {
      "code": 6012,
      "name": "noLimitForToken",
      "msg": "A token would leave the wallet that has no limit set"
    },
    {
      "code": 6013,
      "name": "lookalikeContact",
      "msg": "An address in this transaction looks like one of the wallet's contacts and isn't that contact"
    },
    {
      "code": 6014,
      "name": "tooManyContacts",
      "msg": "The contact list is full"
    },
    {
      "code": 6015,
      "name": "tooManyTokens",
      "msg": "The token list is full"
    },
    {
      "code": 6016,
      "name": "invalidPeriod",
      "msg": "Period length must be greater than zero seconds"
    },
    {
      "code": 6017,
      "name": "overflow",
      "msg": "Arithmetic overflow"
    },
    {
      "code": 6018,
      "name": "judgeAsks",
      "msg": "The judge asks the owner to confirm this transaction: half or more of something would leave to an address new to the wallet"
    },
    {
      "code": 6019,
      "name": "notAuthority",
      "msg": "Only the rules' authority can confirm a transaction the judge asks about"
    },
    {
      "code": 6020,
      "name": "noRecord",
      "msg": "A transaction can only be confirmed for a wallet with a record"
    },
    {
      "code": 6021,
      "name": "shownChanged",
      "msg": "The check's closing step was shown other accounts than its first step"
    },
    {
      "code": 6022,
      "name": "nonceWithRecord",
      "msg": "A wallet with a record can't sign transactions ahead of time (durable nonce): they could be sent hours apart"
    },
    {
      "code": 6023,
      "name": "invalidMode",
      "msg": "Unknown judge mode"
    }
  ],
  "types": [
    {
      "name": "before",
      "docs": [
        "One account the transaction showed the check, as it was when the check began."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lamports",
            "type": "u64"
          },
          {
            "name": "amount",
            "docs": [
              "Its tokens, or `NOT_TOKENS` if it wasn't a token account."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "checked",
      "docs": [
        "A transaction passed the check."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "solOut",
            "docs": [
              "Lamports that left the wallet in this transaction."
            ],
            "type": "u64"
          },
          {
            "name": "solSpent",
            "docs": [
              "How much has left this period, this transaction included."
            ],
            "type": "u64"
          },
          {
            "name": "watched",
            "docs": [
              "Token accounts of the wallet the transaction could change."
            ],
            "type": "u8"
          },
          {
            "name": "tokensOut",
            "docs": [
              "Tokens of which some left the wallet."
            ],
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "judged",
      "docs": [
        "The judge read a transaction (emitted before a refusal too, so a wallet app trying it out",
        "can show why)."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "facts",
            "docs": [
              "sol, tokens, token_max, emptied, more, history, new (see `judge::Facts`)."
            ],
            "type": {
              "array": [
                "u8",
                7
              ]
            }
          },
          {
            "name": "mode",
            "type": "u8"
          },
          {
            "name": "asks",
            "type": "bool"
          },
          {
            "name": "confirmed",
            "type": "bool"
          },
          {
            "name": "gainers",
            "docs": [
              "Addresses that gained, and how many of them were new to the wallet."
            ],
            "type": "u8"
          },
          {
            "name": "newGainers",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "recordChanged",
      "docs": [
        "A wallet's record was made or its mode changed."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "mode",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "rulesChanged",
      "docs": [
        "A wallet's rules were made or changed."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "periodSeconds",
            "type": "i64"
          },
          {
            "name": "solLimit",
            "type": "u64"
          },
          {
            "name": "tokens",
            "type": "u8"
          },
          {
            "name": "contacts",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "seen",
      "docs": [
        "An address that gained something in one of the wallet's transactions."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "address",
            "type": "pubkey"
          },
          {
            "name": "first",
            "docs": [
              "When it first gained, counting from its first time back in the last 50 transactions."
            ],
            "type": "i64"
          },
          {
            "name": "last",
            "docs": [
              "The number of the last recorded transaction it gained in."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "tokenLimit",
      "docs": [
        "How much of one token may leave the wallet in a period."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "limit",
            "docs": [
              "In the token's smallest unit."
            ],
            "type": "u64"
          },
          {
            "name": "spent",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "walletRecord",
      "docs": [
        "What the check remembers of a wallet's own transactions, for the judge (see `judge`):",
        "who gained in them, how much each moved, and what left in the last ten minutes. Only",
        "transactions that passed the check are recorded."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "mode",
            "docs": [
              "Which answers apply: `judge::STRICT` or `judge::FEWER_ASKS`."
            ],
            "type": "u8"
          },
          {
            "name": "open",
            "docs": [
              "True from `begin` to `end`."
            ],
            "type": "bool"
          },
          {
            "name": "confirmed",
            "docs": [
              "The owner confirmed this transaction (`begin_confirmed`)."
            ],
            "type": "bool"
          },
          {
            "name": "shown",
            "docs": [
              "The accounts shown to `begin`, hashed, so `end` reads the same ones."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "before",
            "type": {
              "vec": {
                "defined": {
                  "name": "before"
                }
              }
            }
          },
          {
            "name": "count",
            "docs": [
              "Transactions recorded."
            ],
            "type": "u64"
          },
          {
            "name": "moved",
            "docs": [
              "For each of the last 50: the SOL share's band (bits 0-2), the largest token share's",
              "band (bits 3-5), a token emptied (bit 6), and bit 7 set once used."
            ],
            "type": {
              "array": [
                "u8",
                50
              ]
            }
          },
          {
            "name": "seen",
            "type": {
              "vec": {
                "defined": {
                  "name": "seen"
                }
              }
            }
          },
          {
            "name": "windowStart",
            "docs": [
              "The last ten minutes: when they began, when something last left, the SOL then, what",
              "has left since."
            ],
            "type": "i64"
          },
          {
            "name": "windowLast",
            "type": "i64"
          },
          {
            "name": "windowSolBase",
            "type": "u64"
          },
          {
            "name": "windowSolOut",
            "type": "u64"
          },
          {
            "name": "windowTokens",
            "type": {
              "vec": {
                "defined": {
                  "name": "windowToken"
                }
              }
            }
          },
          {
            "name": "confirmations",
            "docs": [
              "Transactions the owner confirmed after the judge asked."
            ],
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "walletRules",
      "docs": [
        "A wallet's rules, and what one transaction looked like when its check began."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "authority",
            "docs": [
              "Who may change the rules: the wallet itself, or a second key kept apart from it."
            ],
            "type": "pubkey"
          },
          {
            "name": "periodSeconds",
            "type": "i64"
          },
          {
            "name": "periodStart",
            "type": "i64"
          },
          {
            "name": "solLimit",
            "docs": [
              "Lamports that may leave the wallet in a period, and how many have."
            ],
            "type": "u64"
          },
          {
            "name": "solSpent",
            "type": "u64"
          },
          {
            "name": "tokens",
            "docs": [
              "A token with no limit here can't leave the wallet in a checked transaction."
            ],
            "type": {
              "vec": {
                "defined": {
                  "name": "tokenLimit"
                }
              }
            }
          },
          {
            "name": "contacts",
            "docs": [
              "The marks of the wallet's saved contacts (see `marks`)."
            ],
            "type": {
              "vec": {
                "array": [
                  "u8",
                  16
                ]
              }
            }
          },
          {
            "name": "open",
            "docs": [
              "True from `begin` to `end`, which are always in one transaction."
            ],
            "type": "bool"
          },
          {
            "name": "lamportsBefore",
            "docs": [
              "The SOL the wallet and its watched token accounts held when the check began."
            ],
            "type": "u64"
          },
          {
            "name": "watched",
            "type": {
              "vec": {
                "defined": {
                  "name": "watched"
                }
              }
            }
          },
          {
            "name": "passed",
            "docs": [
              "Transactions that have passed the check."
            ],
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "watched",
      "docs": [
        "One of the wallet's token accounts as it was when the check began."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "account",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "docs": [
              "Its tokens. For wrapped SOL, the lamports past its rent reserve."
            ],
            "type": "u64"
          },
          {
            "name": "delegate",
            "docs": [
              "Who else could move tokens out (the default key: nobody), and how many."
            ],
            "type": "pubkey"
          },
          {
            "name": "delegated",
            "type": "u64"
          },
          {
            "name": "closeAuthority",
            "docs": [
              "Who else could close the account (the default key: nobody)."
            ],
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "windowToken",
      "docs": [
        "One token that left the wallet in the last ten minutes."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "base",
            "docs": [
              "What the wallet held of it before the first transaction it left in."
            ],
            "type": "u64"
          },
          {
            "name": "out",
            "type": "u64"
          }
        ]
      }
    }
  ]
};
