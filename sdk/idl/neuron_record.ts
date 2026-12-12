/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/neuron_record.json`.
 */
export type NeuronRecord = {
  "address": "B2WcmVkrmwAQA48zydgkhTutSW9z422FZ4Ny45PE1u9T",
  "metadata": {
    "name": "neuronRecord",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Neuron Network: keeps the live story on Solana, one page an hour, in one unbroken line"
  },
  "instructions": [
    {
      "name": "abandonPage",
      "docs": [
        "Drop the open page without recording it, to start it again."
      ],
      "discriminator": [
        162,
        248,
        201,
        164,
        119,
        181,
        246,
        89
      ],
      "accounts": [
        {
          "name": "recorder",
          "signer": true,
          "relations": [
            "record"
          ]
        },
        {
          "name": "record",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "index",
          "type": "u64"
        }
      ]
    },
    {
      "name": "acceptAdmin",
      "discriminator": [
        112,
        42,
        45,
        90,
        116,
        181,
        13,
        170
      ],
      "accounts": [
        {
          "name": "newAdmin",
          "signer": true
        },
        {
          "name": "record",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "closePage",
      "docs": [
        "Finish the open page once all of its text has arrived."
      ],
      "discriminator": [
        205,
        141,
        25,
        179,
        31,
        1,
        103,
        43
      ],
      "accounts": [
        {
          "name": "recorder",
          "signer": true,
          "relations": [
            "record"
          ]
        },
        {
          "name": "record",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "index",
          "type": "u64"
        }
      ]
    },
    {
      "name": "initialize",
      "docs": [
        "Start a story's record. Only the program's upgrade authority may, so nobody else",
        "can take a story's address first."
      ],
      "discriminator": [
        175,
        175,
        109,
        31,
        13,
        152,
        155,
        237
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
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
                "kind": "arg",
                "path": "id"
              }
            ]
          }
        },
        {
          "name": "program",
          "address": "B2WcmVkrmwAQA48zydgkhTutSW9z422FZ4Ny45PE1u9T"
        },
        {
          "name": "programData"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "id",
          "type": "u64"
        },
        {
          "name": "recorder",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "openPage",
      "docs": [
        "Begin the next page: what it covers and how long its text is."
      ],
      "discriminator": [
        236,
        108,
        156,
        231,
        129,
        28,
        227,
        233
      ],
      "accounts": [
        {
          "name": "recorder",
          "signer": true,
          "relations": [
            "record"
          ]
        },
        {
          "name": "record",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "header",
          "type": {
            "defined": {
              "name": "pageHeader"
            }
          }
        }
      ]
    },
    {
      "name": "proposeAdmin",
      "discriminator": [
        121,
        214,
        199,
        212,
        87,
        39,
        117,
        234
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "record"
          ]
        },
        {
          "name": "record",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "newAdmin",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "setRecorder",
      "discriminator": [
        213,
        241,
        95,
        130,
        50,
        251,
        54,
        146
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "record"
          ]
        },
        {
          "name": "record",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "recorder",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "writeText",
      "docs": [
        "The open page's next piece of text. Every piece but the last is `CHUNK` bytes."
      ],
      "discriminator": [
        110,
        210,
        25,
        117,
        21,
        138,
        90,
        108
      ],
      "accounts": [
        {
          "name": "recorder",
          "signer": true,
          "relations": [
            "record"
          ]
        },
        {
          "name": "record",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "index",
          "type": "u64"
        },
        {
          "name": "offset",
          "type": "u32"
        },
        {
          "name": "bytes",
          "type": "bytes"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "storyRecord",
      "discriminator": [
        161,
        148,
        182,
        160,
        74,
        103,
        16,
        45
      ]
    }
  ],
  "events": [
    {
      "name": "adminChanged",
      "discriminator": [
        232,
        34,
        31,
        226,
        62,
        18,
        19,
        114
      ]
    },
    {
      "name": "adminProposed",
      "discriminator": [
        129,
        249,
        226,
        227,
        199,
        82,
        110,
        243
      ]
    },
    {
      "name": "pageAbandoned",
      "discriminator": [
        117,
        205,
        1,
        39,
        21,
        233,
        81,
        193
      ]
    },
    {
      "name": "pagePosted",
      "discriminator": [
        187,
        167,
        122,
        237,
        194,
        228,
        80,
        231
      ]
    },
    {
      "name": "recordInitialized",
      "discriminator": [
        141,
        114,
        22,
        250,
        9,
        242,
        97,
        8
      ]
    },
    {
      "name": "recorderChanged",
      "discriminator": [
        71,
        208,
        132,
        131,
        133,
        93,
        47,
        244
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "notUpgradeAuthority",
      "msg": "Only the program's upgrade authority can start a record"
    },
    {
      "code": 6001,
      "name": "pageOpen",
      "msg": "A page is already open: finish it or abandon it first"
    },
    {
      "code": 6002,
      "name": "noOpenPage",
      "msg": "No page is open"
    },
    {
      "code": 6003,
      "name": "wrongPage",
      "msg": "That is not the page the record is at"
    },
    {
      "code": 6004,
      "name": "wrongEntry",
      "msg": "A page starts at the entry after the last page's last entry"
    },
    {
      "code": 6005,
      "name": "emptyPage",
      "msg": "A page's last entry can't come before its first"
    },
    {
      "code": 6006,
      "name": "wrongRecordHead",
      "msg": "A page starts from the file hash the last page ended on"
    },
    {
      "code": 6007,
      "name": "badTextLength",
      "msg": "A page's text is at least one byte and at most MAX_TEXT_LEN"
    },
    {
      "code": 6008,
      "name": "wrongOffset",
      "msg": "That piece doesn't start where the text so far ends"
    },
    {
      "code": 6009,
      "name": "wrongChunk",
      "msg": "Every piece but the last is CHUNK bytes, and the last is what is left"
    },
    {
      "code": 6010,
      "name": "textIncomplete",
      "msg": "The page's text hasn't all arrived"
    },
    {
      "code": 6011,
      "name": "notPendingAdmin",
      "msg": "Signer is not the proposed admin"
    },
    {
      "code": 6012,
      "name": "overflow",
      "msg": "The record has reached its last entry number"
    }
  ],
  "types": [
    {
      "name": "adminChanged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "record",
            "type": "pubkey"
          },
          {
            "name": "oldAdmin",
            "type": "pubkey"
          },
          {
            "name": "newAdmin",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "adminProposed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "record",
            "type": "pubkey"
          },
          {
            "name": "proposedAdmin",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "pageAbandoned",
      "docs": [
        "The open page was dropped. Its text pieces stay in the ledger and count for nothing."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "record",
            "type": "pubkey"
          },
          {
            "name": "index",
            "type": "u64"
          },
          {
            "name": "written",
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "pageHeader",
      "docs": [
        "What a page covers. Every field comes from the story's file, so anyone holding a copy",
        "of the file can work out the same header.",
        "",
        "FIELD ORDER IS AN INTERFACE: the page hash is taken over these fields as they are",
        "serialized (little-endian, in this order, no padding: 136 bytes), and the story's",
        "driver builds the same bytes."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "index",
            "docs": [
              "The page's number, from 0."
            ],
            "type": "u64"
          },
          {
            "name": "firstEntry",
            "docs": [
              "The entries of the file this page holds, counted from 0, both included."
            ],
            "type": "u64"
          },
          {
            "name": "lastEntry",
            "type": "u64"
          },
          {
            "name": "prevRecordHead",
            "docs": [
              "The file hash just before the page's first entry (what that entry names as the",
              "one before it), all zeros for the file's first entry."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "recordHead",
            "docs": [
              "The file hash at the page's last entry: the sha256 of that entry."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "firstTurn",
            "docs": [
              "The first and last turn in the page (0 and 0 if it holds no turn)."
            ],
            "type": "u64"
          },
          {
            "name": "lastTurn",
            "type": "u64"
          },
          {
            "name": "lines",
            "docs": [
              "How many of its entries are lines of the story."
            ],
            "type": "u32"
          },
          {
            "name": "chainSlot",
            "docs": [
              "The last block of Neuron Network that wrote any of it (0 if none)."
            ],
            "type": "u64"
          },
          {
            "name": "fromTs",
            "docs": [
              "When the driver wrote the first and the last entry (Unix seconds)."
            ],
            "type": "i64"
          },
          {
            "name": "toTs",
            "type": "i64"
          },
          {
            "name": "textLen",
            "docs": [
              "The length of the page's text in bytes."
            ],
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "pagePosted",
      "docs": [
        "One per closed page. Replaying these from the first must reproduce `StoryRecord::head`."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "record",
            "type": "pubkey"
          },
          {
            "name": "header",
            "type": {
              "defined": {
                "name": "pageHeader"
              }
            }
          },
          {
            "name": "textHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "head",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "postedAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "recordInitialized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "record",
            "type": "pubkey"
          },
          {
            "name": "id",
            "type": "u64"
          },
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "recorder",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "recorderChanged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "record",
            "type": "pubkey"
          },
          {
            "name": "oldRecorder",
            "type": "pubkey"
          },
          {
            "name": "newRecorder",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "storyRecord",
      "docs": [
        "One per story. FIELD ORDER IS AN INTERFACE: the story's driver reads raw byte offsets",
        "(admin 8..40, recorder 40..72, id 72..80, page_count 80..88, next_entry 88..96,",
        "record_head 96..128, head 128..160, text_bytes 160..168, last_posted_at 168..176,",
        "last 176..312, last_text_hash 312..344, open 344, page 345..481, written 481..485,",
        "text_hash 485..517, bump 517, pending_admin 518..550).",
        "Only ever append new fields after `pending_admin`."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "recorder",
            "docs": [
              "The only key allowed to post pages."
            ],
            "type": "pubkey"
          },
          {
            "name": "id",
            "type": "u64"
          },
          {
            "name": "pageCount",
            "docs": [
              "Closed pages so far: the next page's number."
            ],
            "type": "u64"
          },
          {
            "name": "nextEntry",
            "docs": [
              "The entry the next page starts at."
            ],
            "type": "u64"
          },
          {
            "name": "recordHead",
            "docs": [
              "The file hash the last closed page ended on (zeros before the first)."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "head",
            "docs": [
              "Hash chain over every closed page."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "textBytes",
            "docs": [
              "Bytes of text in all closed pages."
            ],
            "type": "u64"
          },
          {
            "name": "lastPostedAt",
            "type": "i64"
          },
          {
            "name": "last",
            "docs": [
              "The last closed page and its text hash."
            ],
            "type": {
              "defined": {
                "name": "pageHeader"
              }
            }
          },
          {
            "name": "lastTextHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "open",
            "docs": [
              "A page is being written: `page` is its header, `written` how much of its text has",
              "arrived and `text_hash` the hash over that much."
            ],
            "type": "bool"
          },
          {
            "name": "page",
            "type": {
              "defined": {
                "name": "pageHeader"
              }
            }
          },
          {
            "name": "written",
            "type": "u32"
          },
          {
            "name": "textHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "pendingAdmin",
            "docs": [
              "Proposed new admin (two-step handover); default = none."
            ],
            "type": "pubkey"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "chunk",
      "docs": [
        "Bytes of text in every `write_text` but a page's last, which carries what is left.",
        "Fixed, so a page's text hash depends on the text alone and not on how it was sent.",
        "900 leaves room in a 1,232-byte transaction for a priority fee."
      ],
      "type": "u32",
      "value": "900"
    },
    {
      "name": "maxTextLen",
      "docs": [
        "The longest text one page may hold (1 MiB, about 1,165 transactions)."
      ],
      "type": "u32",
      "value": "1048576"
    },
    {
      "name": "recordSeed",
      "docs": [
        "PDA seed for a story's record: [RECORD_SEED, id (u64 LE)]."
      ],
      "type": "bytes",
      "value": "[114, 101, 99, 111, 114, 100]"
    }
  ]
};
