//! `neuron-node`: run the Neuron rollup, follow another node's, replay it, inspect genesis,
//! set up settlement.

use {
    anyhow::{bail, Context, Result},
    clap::{Args, Parser, Subcommand},
    log::{error, info},
    neuron_node::{
        announce, bridge,
        chain::ProofSnapshotOptions,
        chain::{replay_data_dir_checking, replay_data_dir_from_checking},
        check_answer::{self, CheckError, CheckOptions, Settled},
        config::{Config, LaneConfig, StorageConfig},
        facts::Facts,
        follow::{Ended, FollowOptions, Follower, ReportOptions, SolanaOptions, Source},
        genesis::Genesis,
        lane::{Answers, Runner, Share},
        models,
        node::{RpcOptions, SettlementInfo},
        server::{self, Listeners},
        settlement::{self, rollup_pda, Settlement},
        snapshot::{self, Snapshot},
        store, upload,
        util::{read_keypair, Redactor},
        version_news,
        write::{list_models, Asked, Job, NoneChosen, Pace, WriteOptions, Writer},
        Node, NodeOptions,
    },
    neuron_sequencer::lane::{instruction, rules_address, Rules},
    solana_hash::Hash,
    solana_instruction::Instruction,
    solana_pubkey::Pubkey,
    solana_rpc_client::nonblocking::rpc_client::RpcClient,
    solana_signer::Signer,
    solana_transaction::Transaction,
    std::{
        net::SocketAddr,
        path::PathBuf,
        str::FromStr,
        sync::{atomic::AtomicBool, Arc},
        time::{Duration, Instant},
    },
};

/// Where the live chain's checkpoints are: Solana's devnet, through its public RPC.
const DEFAULT_SOLANA_RPC: &str = "https://api.devnet.solana.com";

#[derive(Parser)]
#[command(
    name = "neuron-node",
    version,
    about = "Neuron rollup node",
    args_conflicts_with_subcommands = true
)]
struct Cli {
    #[command(subcommand)]
    command: Option<Command>,
    #[command(flatten)]
    run: RunArgs,
}

#[derive(Subcommand)]
enum Command {
    /// Run the node (the default).
    Run(RunArgs),
    /// Follow another node: get its blocks, re-execute every one here, and stop at the first
    /// whose result differs from what that node recorded. Makes no blocks of its own.
    Follow(FollowArgs),
    /// Write answers for a node's model lane on this machine's cards. The node gives it requests
    /// when it asks, reads every answer again on its own cards before a block holds it, and has
    /// to list this machine's key first (`[lane.outside] keys`). Needs no copy of the chain.
    Write(WriteArgs),
    #[command(
        about = "Test this machine: its cards, their memory, its memory and whether it is sealed, then the chain's models with what each needs here and whether it can write answers and check the chain with each; and choose the ones it writes answers with or checks"
    )]
    Models(ModelsArgs),
    /// Let operators' machines in, or take them out, on a running node, with no restart. Signed
    /// with the key the node's `[lane.outside] invite_key` names. Prints the list as it is now.
    Invite(InviteArgs),
    /// Say this machine belongs to a wallet: the machine's half of a link the wallet signed on the
    /// Operators page. Run the command the page shows, within five minutes.
    Link(LinkArgs),
    /// Re-execute every block from genesis with the recorded timestamps and check
    /// each blockhash and state root. Exits non-zero on the first mismatch.
    Replay {
        #[arg(long)]
        data_dir: PathBuf,
        #[command(flatten)]
        lane: LaneArgs,
    },
    /// Check one answer a model gave on the chain, completely, with no copy of the chain: that
    /// its block holds it, that the block leads to a checkpoint on Solana, and that the model
    /// writes those very words. Exits 0 when all of that holds, 1 when the answer is wrong or
    /// what the node gave doesn't hold together, 2 when it couldn't be checked, and 3 when it is
    /// right and its block has no checkpoint on Solana (yet).
    CheckAnswer(CheckAnswerArgs),
    /// Print the genesis blockhash and state root (creating the data dir's genesis
    /// from the config if it doesn't exist yet).
    Info(ChainArgs),
    /// Send `initialize` to the neuron_settlement program for this chain.
    InitSettlement {
        #[command(flatten)]
        chain: ChainArgs,
        /// Admin keypair: signs and pays for the rollup state account.
        #[arg(long)]
        admin: PathBuf,
        /// The chain's genesis blockhash (base58), for a chain whose data dir is on another
        /// machine (its `neuron-node info`, or the terminal's /rpc/info). Without it and
        /// --genesis-state-root, both come from the data dir.
        #[arg(long, requires = "genesis_state_root")]
        genesis_blockhash: Option<String>,
        /// The chain's genesis state root (hex), with --genesis-blockhash.
        #[arg(long, requires = "genesis_blockhash")]
        genesis_state_root: Option<String>,
    },
    /// Add a model to a running chain with the model lane: look at its file, put it in its
    /// place, announce it.
    #[command(subcommand)]
    Model(ModelCommand),
}

#[derive(Subcommand)]
enum ModelCommand {
    #[command(about = "What a model file is: its address on the chain, hash, size and shape")]
    Show {
        file: PathBuf,
        #[arg(
            long,
            help = "Print them as the JSON `model announce --facts` reads, and nothing else"
        )]
        json: bool,
    },
    /// Put a model file where a node with this data dir looks for it. The node may be running.
    Place {
        file: PathBuf,
        #[arg(long)]
        data_dir: PathBuf,
    },
    #[command(
        about = "Announce a model: from a slot far enough ahead for operators to download its file, it goes live in the first block of a node that has the file. Signed by the lane's authority key, which pays the fee"
    )]
    Announce {
        #[command(flatten)]
        model: AnnouncedModel,
        #[arg(
            long,
            default_value_t = neuron_node::config::DEFAULT_READ_PRICE,
            help = "Lamports for each word a conversation with it reads"
        )]
        read_price: u64,
        #[arg(
            long,
            default_value_t = neuron_node::config::DEFAULT_WRITE_PRICE,
            help = "Lamports for each word it writes"
        )]
        write_price: u64,
        #[arg(
            long,
            help = "The slot it may go live from. Default: picked from the chain's pace, at least an hour ahead, or longer for a big file: twice the time it takes to download at 10 MB/s"
        )]
        from_slot: Option<u64>,
        #[command(flatten)]
        send: SendArgs,
    },
    /// Send an announced model's file to the node that makes the blocks, over the web: for a node on
    /// a machine you can't put it on with `place`. Run again, from this machine or another, it
    /// carries on where it stopped.
    Upload {
        file: PathBuf,
        /// The lane's authority keypair, which signs each piece. It stays on this machine. Without
        /// it the file goes unsigned, which the node takes only for a model announced and not live
        /// yet, and only if the whole file is the one announced.
        #[arg(long)]
        authority: Option<PathBuf>,
        /// The node's RPC address, or a site that passes /sync on to it (https://neuronnetwork.dev).
        /// An RPC token goes in the environment, as NEURON_FOLLOW_TOKEN.
        #[arg(long)]
        to: String,
    },
    /// Take back the announcement of a model that isn't live yet.
    Retract {
        /// The model's address.
        model: String,
        #[command(flatten)]
        send: SendArgs,
    },
}

#[derive(Args)]
#[group(required = true, multiple = false)]
struct AnnouncedModel {
    #[arg(help = "The model's file")]
    file: Option<PathBuf>,
    #[arg(
        long,
        help = "The model's facts instead of its file, as `model show --json` prints them on a machine that has the file"
    )]
    facts: Option<PathBuf>,
}

#[derive(Args)]
struct SendArgs {
    /// The lane's authority keypair.
    #[arg(long)]
    authority: PathBuf,
    /// The chain's RPC.
    #[arg(long, default_value = "http://127.0.0.1:8899")]
    rpc: String,
}

#[derive(Args, Default)]
struct RunArgs {
    /// Config file (.toml, or JSON).
    #[arg(long, short)]
    config: Option<PathBuf>,
    #[arg(long)]
    data_dir: Option<PathBuf>,
    #[arg(long)]
    rpc_addr: Option<SocketAddr>,
    #[arg(long)]
    block_time_ms: Option<u64>,
    #[arg(long)]
    empty_block_ms: Option<u64>,
    /// Don't start the settlement poster even if the config has a settlement section.
    #[arg(long)]
    no_settlement: bool,
    /// Refuse requestAirdrop (same as airdrop_max_lamports = 0).
    #[arg(long)]
    no_airdrop: bool,
    /// Don't start the bridge's deposit relayer even if the config has a bridge section.
    #[arg(long)]
    no_bridge: bool,
    #[command(flatten)]
    lane: LaneArgs,
}

/// The model lane's engine, on a chain with the lane (they override the config's `[lane]`).
#[derive(Args, Default, Clone)]
struct LaneArgs {
    /// Apply the answers recorded in blocks without running them again. For a machine that
    /// can't run the models: it then can't tell a wrong answer from a right one.
    #[arg(long)]
    trust_answers: bool,
    /// Which answers to run again: `auto` (every one while the node keeps up, otherwise as many
    /// as it can), `all`, a share such as `1/20`, or `none` (as --trust-answers).
    #[arg(long, value_name = "SETTING")]
    check_answers: Option<Share>,
    /// Run the lane's engine on a graphics card (a neuron-node built with --features gpu).
    #[arg(long)]
    lane_gpu: bool,
    /// Run it on several cards: `all`, or a list such as `0,2` (`neuron-llm cards` shows them).
    /// `0+1` splits a model over two.
    #[arg(long, value_name = "LIST")]
    lane_cards: Option<String>,
    /// Run only these models added since genesis, by address, with commas between them, or
    /// `none`: their answers are run again and their files kept. The answers of any other are
    /// taken as recorded, and only its outline is kept. Default: every one.
    #[arg(long, value_name = "ADDRESSES", value_delimiter = ',')]
    models: Option<Vec<String>>,
}

impl LaneArgs {
    fn apply(self, mut config: LaneConfig) -> LaneConfig {
        config.models = self.models.or(config.models);
        config.trust_answers |= self.trust_answers;
        config.check_answers = self.check_answers.unwrap_or(config.check_answers);
        config.gpu |= self.lane_gpu;
        config.cards = self.lane_cards.or(config.cards);
        config
    }
}

#[derive(Args)]
struct FollowArgs {
    /// The node to follow: its RPC address, or a site that passes /sync on to it.
    #[arg(long)]
    from: String,
    /// This copy of the chain. A new one gets the chain's genesis and the newest snapshot
    /// the followed node has.
    #[arg(long)]
    data_dir: PathBuf,
    /// The keypair that signs this node's reports. Default: operator-key.json in the
    /// data dir, made on the first start.
    #[arg(long)]
    key: Option<PathBuf>,
    /// The Solana RPC to read the chain's checkpoints from, when the followed node says it
    /// posts them.
    #[arg(long, default_value = DEFAULT_SOLANA_RPC)]
    solana_rpc: String,
    /// The chain id the chain is registered under on Solana. Default: what the followed
    /// node says.
    #[arg(long)]
    chain_id: Option<u64>,
    /// Don't compare with the checkpoints on Solana.
    #[arg(long)]
    no_solana: bool,
    /// Where signed reports go. Default: /feed/operators at the address followed.
    #[arg(long)]
    report_to: Option<String>,
    /// Don't send reports.
    #[arg(long)]
    no_report: bool,
    /// Reports go out once a day. This is how long to wait before trying again to send one that
    /// didn't get through.
    #[arg(long, default_value_t = 600)]
    report_every_secs: u64,
    /// Serve this copy over JSON-RPC here (read-only: it takes no transactions). Another
    /// node can follow it from this address.
    #[arg(long)]
    rpc_addr: Option<SocketAddr>,
    /// The most a new data dir may download (genesis files, the first snapshot, and models added
    /// since genesis), and the largest file of a model added later that is fetched.
    #[arg(long, default_value_t = 8192)]
    max_download_mb: u64,
    /// Take on the rule changes the followed chain has scheduled (post-quantum keys, the model
    /// lane), now and while following. Without it this node stops before the first block under
    /// one and says so.
    #[arg(long)]
    accept_upgrades: bool,
    /// Archived blocks kept on disk; the oldest go first. 0 keeps every block.
    #[arg(long, default_value_t = 1024)]
    keep_blocks_mb: u64,
    /// Blocks whose transactions are kept in memory, for lookups and for a node that
    /// follows this one.
    #[arg(long, default_value_t = 2000)]
    history_slots: u64,
    #[command(flatten)]
    lane: LaneArgs,
}

#[derive(Args)]
struct WriteArgs {
    /// The node to write for: its RPC address, or a site that passes /sync and /rpc on to it.
    #[arg(long = "for", value_name = "URL")]
    node: String,
    /// Where the chain's genesis files, its models and this machine's key are kept. A following
    /// node's data dir has them already.
    #[arg(long)]
    data_dir: PathBuf,
    /// The operator's keypair, which signs everything this machine sends. Default:
    /// operator-key.json in the data dir, made on the first start.
    #[arg(long)]
    key: Option<PathBuf>,
    /// Where it writes: `all` graphics cards, a list such as `0,2` (`neuron-llm cards` shows
    /// them), or `processor`. Default: `all` in a neuron-node built with --features gpu, and
    /// `processor` in one built without.
    #[arg(long, value_name = "LIST")]
    cards: Option<String>,
    #[arg(
        long,
        default_value_t = 8192,
        help = "The most the files of all chosen models may take together"
    )]
    max_download_mb: u64,
    #[arg(
        long,
        value_delimiter = ',',
        value_name = "LIST",
        help = "The models this machine writes answers with, as addresses separated by commas. It downloads and serves these and no others, and keeps the choice in its data dir for every later start"
    )]
    models: Option<Vec<String>>,
    /// Print the chain's models with the size of each download, the memory each needs on this
    /// machine and on each card, and whether it fits, and leave.
    #[arg(long)]
    list_models: bool,
}

#[derive(Args)]
struct ModelsArgs {
    #[arg(
        long = "for",
        value_name = "URL",
        help = "The node the machine writes for, or a site that passes /sync and /rpc on to it"
    )]
    node: String,
    #[arg(long, help = "The machine's data dir, where its choice is kept")]
    data_dir: PathBuf,
    #[arg(
        long,
        value_name = "LIST",
        help = "The cards it writes on, as for `write`"
    )]
    cards: Option<String>,
    #[arg(
        long,
        value_delimiter = ',',
        value_name = "LIST",
        help = "Choose these models, as addresses separated by commas, in place of the ones chosen for writing before. The machine takes it on at its next start. A machine that only checks the chain is given its models with `follow --models`"
    )]
    choose: Option<Vec<String>>,
    #[arg(
        long,
        value_parser = ["write", "check", "both"],
        help = "Show only the models this machine can run for this job: `write` answers, `check` the chain, or `both`"
    )]
    job: Option<String>,
}

#[derive(Args)]
struct InviteArgs {
    /// The node: its RPC address, or a site that passes /sync and /rpc on to it.
    #[arg(long = "to", value_name = "URL")]
    node: String,
    /// The keypair of the key that changes the list.
    #[arg(long)]
    key: PathBuf,
    /// Keys (base58) to let in.
    #[arg(long)]
    add: Vec<String>,
    /// Keys (base58) to take out.
    #[arg(long)]
    remove: Vec<String>,
    /// Print the machines that asked to join, oldest first, with when each asked, and change
    /// nothing.
    #[arg(long, conflicts_with_all = ["add", "remove", "unblock"])]
    requests: bool,
    #[arg(long, conflicts_with_all = ["add", "remove"], help = "Wallets (base58) blocked after three of their machines were taken out: they may lend again, and those machines get their chances back")]
    unblock: Vec<String>,
}

#[derive(Args)]
struct LinkArgs {
    #[arg(long = "to", value_name = "URL")]
    node: String,
    #[arg(long)]
    key: Option<PathBuf>,
    #[arg(long)]
    data_dir: Option<PathBuf>,
    #[arg(
        long,
        value_name = "BASE64",
        help = "The words the wallet signed, as the Operators page gives them"
    )]
    words: String,
    #[arg(long)]
    signature: String,
}

#[derive(Args)]
struct CheckAnswerArgs {
    /// Any node of the chain, or a site that passes /rpc and /sync on to one. It isn't believed:
    /// everything it gives is checked.
    #[arg(long)]
    from: String,
    /// The conversation's address.
    conversation: String,
    /// The block of the answer, or of its question. Default: the conversation's newest answer.
    slot: Option<u64>,
    /// The model's file (.nllm), if it is on this machine.
    #[arg(long)]
    model: Option<PathBuf>,
    /// Where model files are kept between checks. One that isn't there is fetched from the node.
    /// Default: ~/.cache/neuron/models.
    #[arg(long)]
    models_dir: Option<PathBuf>,
    /// The largest model file to fetch.
    #[arg(long, default_value_t = 8192)]
    max_download_mb: u64,
    /// The Solana RPC to read the chain's checkpoints from.
    #[arg(long, default_value = DEFAULT_SOLANA_RPC)]
    solana_rpc: String,
    /// The chain id the chain is registered under on Solana. Default: what the node says. Give it
    /// to be sure which chain the answer is on: anyone can register one of their own.
    #[arg(long)]
    chain_id: Option<u64>,
    /// Don't look for the answer's block on Solana.
    #[arg(long)]
    no_solana: bool,
}

#[derive(Args)]
struct ChainArgs {
    #[arg(long, short)]
    config: Option<PathBuf>,
    #[arg(long)]
    data_dir: Option<PathBuf>,
}

impl ChainArgs {
    fn load(&self) -> Result<(Option<Config>, PathBuf)> {
        let config = self.config.as_deref().map(Config::load).transpose()?;
        let data_dir = match (&self.data_dir, &config) {
            (Some(d), _) => d.clone(),
            (None, Some(c)) => c.data_dir.clone(),
            (None, None) => bail!("pass --config or --data-dir"),
        };
        Ok((config, data_dir))
    }
}

fn main() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();
    let cli = Cli::parse();
    let result = match cli.command {
        None => run(cli.run),
        Some(Command::Run(args)) => run(args),
        Some(Command::Follow(args)) => follow(args),
        Some(Command::Write(args)) => write(args),
        Some(Command::Models(args)) => show_models(args),
        Some(Command::Invite(args)) => invite(args),
        Some(Command::Link(args)) => link(args),
        Some(Command::Replay { data_dir, lane }) => replay(data_dir, lane),
        Some(Command::CheckAnswer(args)) => std::process::exit(check_answer(args)),
        Some(Command::Info(args)) => print_info(args),
        Some(Command::InitSettlement {
            chain,
            admin,
            genesis_blockhash,
            genesis_state_root,
        }) => init_settlement(chain, admin, genesis_blockhash.zip(genesis_state_root)),
        Some(Command::Model(command)) => model(command),
    };
    if let Err(e) = result {
        eprintln!("error: {e:#}");
        std::process::exit(1);
    }
}

fn run(args: RunArgs) -> Result<()> {
    let config = args.config.as_deref().map(Config::load).transpose()?;
    let data_dir = match (&args.data_dir, &config) {
        (Some(d), _) => d.clone(),
        (None, Some(c)) => c.data_dir.clone(),
        (None, None) => bail!("pass --config (or --data-dir for an existing chain)"),
    };
    let rpc_addr = args
        .rpc_addr
        .or(config.as_ref().map(|c| c.rpc_addr))
        .unwrap_or_else(|| neuron_node::config::DEFAULT_RPC_ADDR.parse().unwrap());
    let airdrop_max_lamports = match (args.no_airdrop, &config) {
        (true, _) => 0,
        (false, Some(c)) => c.airdrop_max_lamports,
        (false, None) => neuron_node::config::DEFAULT_AIRDROP_MAX_LAMPORTS,
    };
    let options = NodeOptions {
        data_dir,
        block_time_ms: args
            .block_time_ms
            .or(config.as_ref().map(|c| c.block_time_ms))
            .unwrap_or(neuron_node::config::DEFAULT_BLOCK_TIME_MS),
        empty_block_ms: args
            .empty_block_ms
            .or(config.as_ref().map(|c| c.empty_block_ms))
            .unwrap_or(neuron_node::config::DEFAULT_EMPTY_BLOCK_MS),
        airdrop_max_lamports,
        tx_history_slots: config.as_ref().and_then(|c| c.tx_history_slots),
        proof_snapshots: config
            .as_ref()
            .and_then(|c| c.settlement.as_ref())
            .map(|s| ProofSnapshotOptions {
                every: s.every_blocks,
                keep: s.proof_snapshots,
            }),
        storage: config.as_ref().and_then(|c| c.storage.clone()),
        upgrades: config.as_ref().map(|c| c.upgrades).unwrap_or_default(),
        lane: args
            .lane
            .apply(config.as_ref().map(|c| c.lane.clone()).unwrap_or_default()),
        follows: false,
        settlement: config
            .as_ref()
            .and_then(|c| c.settlement.as_ref())
            .filter(|_| !args.no_settlement)
            .map(|s| SettlementInfo {
                chain_id: s.chain_id,
                every_blocks: s.every_blocks,
            }),
        rpc: RpcOptions {
            auth_token: config.as_ref().and_then(|c| c.rpc_auth_token.clone()),
            cors_origins: config
                .as_ref()
                .map(|c| c.rpc_cors_origins.clone())
                .unwrap_or_default(),
            ..RpcOptions::default()
        },
    };
    if options.block_time_ms == 0 {
        bail!("block_time_ms must be > 0");
    }
    // Settlement configured: its key must be readable now, not fail later in the
    // background with settlement quietly off.
    let settlement = match config.as_ref().and_then(|c| c.settlement.clone()) {
        Some(_) if args.no_settlement => {
            info!("settlement poster disabled (--no-settlement)");
            None
        }
        Some(s) => {
            let sequencer =
                read_keypair(&s.sequencer_keypair).context("settlement.sequencer_keypair")?;
            Some((s, sequencer))
        }
        None => None,
    };
    let relayer = match config
        .as_ref()
        .and_then(|c| c.bridge.clone().zip(c.settlement.clone()))
    {
        Some(_) if args.no_bridge => {
            info!("bridge relayer disabled (--no-bridge)");
            None
        }
        Some((b, s)) => {
            let relayer = read_keypair(&b.relayer_keypair).context("bridge.relayer_keypair")?;
            Some((s, b, relayer))
        }
        None => None,
    };
    let faucet = config
        .as_ref()
        .and_then(|c| c.genesis.faucet_keypair.as_deref())
        .map(read_keypair)
        .transpose()?;

    let node = Arc::new(Node::open(
        options,
        config.as_ref().map(|c| &c.genesis),
        faucet,
    )?);
    info!(
        "chain at slot {}, genesis {}, data dir {}",
        node.chain().slot(),
        node.chain().genesis_hash(),
        node.data_dir().display()
    );

    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()?;
    runtime.block_on(async move {
        let listeners = Listeners::bind(rpc_addr).await?;
        let stop = Arc::new(AtomicBool::new(false));
        let block_loop = node.spawn_block_loop(stop.clone());

        if let Some((settlement, sequencer)) = settlement {
            let lookup_node = node.clone();
            let lookup: settlement::LocalBlock = Arc::new(move |slot| {
                lookup_node
                    .chain()
                    .header(slot)
                    .map(|h| (h.blockhash, h.state_root))
            });
            tokio::spawn(settlement::run_poster(
                settlement,
                sequencer,
                node.subscribe_tip(),
                lookup,
            ));
        }
        if let Some((settlement, bridge_config, relayer)) = relayer {
            tokio::spawn(bridge::run_relayer(
                settlement,
                bridge_config,
                relayer,
                node.clone(),
            ));
        }

        let served = server::serve(node.clone(), listeners, shutdown_signal()).await;
        stop.store(true, std::sync::atomic::Ordering::Relaxed);
        let _ = tokio::task::spawn_blocking(move || block_loop.join()).await;
        // With snapshots on, stop at a snapshot: the next start re-executes nothing.
        let saved = tokio::task::spawn_blocking({
            let node = node.clone();
            move || node.save_snapshot()
        })
        .await;
        match saved {
            Ok(Ok(Some(slot))) => info!("saved a snapshot at slot {slot}"),
            Ok(Ok(None)) => {}
            Ok(Err(e)) => error!("couldn't save a snapshot on the way out: {e:#}"),
            Err(e) => error!("couldn't save a snapshot on the way out: {e}"),
        }
        info!("stopped at slot {}", node.chain().slot());
        served
    })
}

#[cfg(not(unix))]
async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
    info!("shutting down");
}

/// Ctrl-C or a kill (SIGTERM: what a host sends before stopping the process).
#[cfg(unix)]
async fn shutdown_signal() {
    let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        .expect("a SIGTERM handler");
    tokio::select! {
        _ = tokio::signal::ctrl_c() => {}
        _ = term.recv() => {}
    }
    info!("shutting down");
}

fn follow(args: FollowArgs) -> Result<()> {
    let from = args.from.trim_end_matches('/').to_string();
    let options = FollowOptions {
        token: std::env::var("NEURON_FOLLOW_TOKEN")
            .ok()
            .filter(|t| !t.is_empty()),
        data_dir: args.data_dir,
        key: args.key,
        solana: (!args.no_solana).then(|| SolanaOptions {
            rpc_url: args.solana_rpc,
            chain_id: args.chain_id,
        }),
        report: (!args.no_report).then(|| ReportOptions {
            to: args
                .report_to
                .unwrap_or_else(|| format!("{from}/feed/operators")),
            every: Duration::from_secs(args.report_every_secs.max(60)),
        }),
        max_download_bytes: args.max_download_mb.saturating_mul(1 << 20),
        accept_upgrades: args.accept_upgrades,
        storage: StorageConfig {
            snapshot_every_slots: 1_000,
            snapshots_keep: 3,
            archive_max_bytes: args.keep_blocks_mb.saturating_mul(1 << 20),
        },
        tx_history_slots: Some(args.history_slots.max(1)),
        lane: args.lane.apply(LaneConfig::default()),
        rpc: RpcOptions::default(),
        from,
    };
    // Heard for as long as the process runs, whatever it is doing: a first start can spend an
    // hour on its downloads.
    let signals = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(1)
        .enable_all()
        .build()?;
    let (stop, stopped) = tokio::sync::watch::channel(false);
    signals.spawn(async move {
        shutdown_signal().await;
        let _ = stop.send(true);
    });
    let source = Source::new(&options.from, options.token.clone())?;
    signals.spawn(version_news::tell(source, version_news::newer_version));
    loop {
        // One runtime for each time the chain is opened. When the copy takes on a rule change,
        // everything that held the chain as it was goes with it, down to the connections its RPC
        // had open: that one may have run a block by the old rules.
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()?;
        let ended = runtime.block_on(follow_once(&options, args.rpc_addr, stopped.clone()));
        match ended {
            Ok(Ended::TakeOn(change)) => {
                info!(
                    "the followed chain has {} from slot {}: taking it on",
                    change.what, change.slot
                );
                runtime.shutdown_timeout(Duration::from_secs(60));
            }
            ended => {
                // Nothing left running here is worth waiting for: what has to be on disk is.
                runtime.shutdown_background();
                return ended.map(|_| ());
            }
        }
    }
}

fn invite(args: InviteArgs) -> Result<()> {
    let token = std::env::var("NEURON_FOLLOW_TOKEN")
        .ok()
        .filter(|t| !t.is_empty());
    if args.requests {
        let key = read_keypair(&args.key)?;
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()?;
        for (key, at) in runtime.block_on(neuron_node::invite::requests(&args.node, token, key))? {
            println!("{key}  {}", neuron_node::date::utc(at));
        }
        return Ok(());
    }
    if !args.unblock.is_empty() {
        let key = read_keypair(&args.key)?;
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()?;
        let freed = runtime.block_on(neuron_node::invite::unblock(
            &args.node,
            token,
            key,
            args.unblock,
        ))?;
        println!("{freed} machines have their chances back");
        return Ok(());
    }
    let change = neuron_node::outside::Invite {
        add: args.add,
        remove: args.remove,
    };
    let key = read_keypair(&args.key)?;
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    let keys = runtime.block_on(neuron_node::invite::send(&args.node, token, key, change))?;
    for key in keys {
        println!("{key}");
    }
    Ok(())
}

fn signed_words(base64: &str) -> Result<String> {
    let bytes = neuron_node::util::unb64(base64)
        .context("--words isn't what the Operators page gives: copy the whole command")?;
    String::from_utf8(bytes)
        .context("--words isn't what the Operators page gives: copy the whole command")
}

fn link(args: LinkArgs) -> Result<()> {
    let path = match (args.key, args.data_dir) {
        (Some(key), _) => key,
        (None, Some(dir)) => dir.join(neuron_node::follow::KEY_FILE),
        (None, None) => anyhow::bail!(
            "say which key this machine uses: --key, or --data-dir where its operator-key.json is"
        ),
    };
    let key = read_keypair(&path)?;
    let token = std::env::var("NEURON_FOLLOW_TOKEN")
        .ok()
        .filter(|t| !t.is_empty());
    let link = neuron_node::outside::Link {
        words: signed_words(&args.words)?,
        signature: args.signature,
    };
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    let linked = runtime.block_on(neuron_node::link::send(&args.node, token, key, link))?;
    println!("linked to {}: {}", linked.wallet, linked.state);
    Ok(())
}

fn model_addresses(list: &[String]) -> Result<Vec<Pubkey>> {
    list.iter()
        .map(|m| {
            Pubkey::from_str(m.trim()).map_err(|_| anyhow::anyhow!("{m:?} isn't a model address"))
        })
        .collect()
}

fn writer_options(node: &str, data_dir: PathBuf, cards: Option<String>) -> WriteOptions {
    let every_card = if cfg!(feature = "gpu") {
        "all"
    } else {
        "processor"
    };
    WriteOptions {
        from: node.trim_end_matches('/').to_string(),
        token: std::env::var("NEURON_FOLLOW_TOKEN")
            .ok()
            .filter(|t| !t.is_empty()),
        data_dir,
        key: None,
        max_download_bytes: 0,
        lane: LaneConfig {
            cards: Some(cards.unwrap_or_else(|| every_card.into())),
            ..LaneConfig::default()
        },
        models: None,
        #[cfg(feature = "test-hooks")]
        fake_free_memory: None,
        #[cfg(feature = "test-hooks")]
        fake_cards_memory: None,
        #[cfg(feature = "test-hooks")]
        fake_disk: None,
        #[cfg(feature = "test-hooks")]
        fake_card: None,
    }
}

async fn print_models(options: &WriteOptions, asked: &Asked) -> Result<()> {
    println!("{}", list_models(options, asked).await?.lines().join("\n"));
    Ok(())
}

fn jobs_named(job: Option<&str>) -> Vec<Job> {
    match job {
        Some("write") => vec![Job::Write],
        Some("check") => vec![Job::Check],
        Some("both") => vec![Job::Write, Job::Check],
        _ => Vec::new(),
    }
}

fn show_models(args: ModelsArgs) -> Result<()> {
    let options = writer_options(&args.node, args.data_dir, args.cards);
    let asked = Asked {
        jobs: jobs_named(args.job.as_deref()),
        choose: args.choose.as_deref().map(model_addresses).transpose()?,
    };
    let runtime = tokio::runtime::Runtime::new()?;
    runtime.block_on(print_models(&options, &asked))?;
    if asked.choose.is_some() {
        println!("Kept. The machine takes it on at its next start, unless the command that starts it has --models, which replaces this choice.");
    }
    Ok(())
}

fn write(args: WriteArgs) -> Result<()> {
    let listing = writer_options(&args.node, args.data_dir, args.cards);
    let options = WriteOptions {
        key: args.key,
        max_download_bytes: args.max_download_mb.saturating_mul(1 << 20),
        models: args.models.as_deref().map(model_addresses).transpose()?,
        ..listing.clone()
    };
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()?;
    if args.list_models {
        return runtime.block_on(print_models(&listing, &Asked::default()));
    }
    let (pace, paced) = tokio::sync::watch::channel(Pace::Write);
    // The first signal finishes what is in hand, and a second one leaves at once.
    runtime.spawn(async move {
        shutdown_signal().await;
        let _ = pace.send(Pace::Finish);
        shutdown_signal().await;
        let _ = pace.send(Pace::Stop);
    });
    let source = Source::new(&options.from, options.token.clone())?;
    runtime.spawn(version_news::tell(
        source,
        version_news::last_day_or_newer_version,
    ));
    let ended = runtime.block_on(async {
        let mut stopped = paced.clone();
        let writer = tokio::select! {
            opened = Writer::open(&options) => opened,
            _ = stopped.wait_for(|p| *p != Pace::Write) => return Ok(()),
        };
        if writer.as_ref().is_err_and(|e| e.is::<NoneChosen>()) {
            print_models(&listing, &Asked::default()).await?;
        }
        writer?.run(paced).await
    });
    // A card's thread still writing isn't waited for: the node gives its requests to another.
    runtime.shutdown_background();
    ended
}

/// Open the copy and follow until it is asked to stop, can't go on, or has a rule change to take
/// on, which takes opening it again.
async fn follow_once(
    options: &FollowOptions,
    rpc_addr: Option<SocketAddr>,
    stopped: tokio::sync::watch::Receiver<bool>,
) -> Result<Ended> {
    let wait = |mut stopped: tokio::sync::watch::Receiver<bool>| async move {
        let _ = stopped.wait_for(|stop| *stop).await;
    };
    let follower = tokio::select! {
        opened = Follower::open(options) => opened?,
        _ = wait(stopped.clone()) => return Ok(Ended::Stopped),
    };
    if let Some(addr) = rpc_addr {
        let listeners = Listeners::bind(addr).await?;
        tokio::spawn(server::serve(
            follower.node.clone(),
            listeners,
            wait(stopped.clone()),
        ));
    }
    follower.run(wait(stopped)).await
}

fn model(command: ModelCommand) -> Result<()> {
    let show = |file: &models::ModelFile, vocab: u32, context: u32| {
        println!("address     {}", file.model);
        println!("sha256      {}", hex::encode(file.sha256));
        println!(
            "size        {} bytes ({:.1} MB)",
            file.length,
            file.length as f64 / 1e6
        );
        println!("vocabulary  {vocab} tokens");
        println!("context     {context} tokens");
    };
    match command {
        ModelCommand::Show { file, json } => {
            let facts = facts_of_file(&file)?;
            if json {
                println!("{}", facts.to_json());
            } else {
                show(&facts.file, facts.vocab, facts.context);
            }
            Ok(())
        }
        ModelCommand::Place { file, data_dir } => {
            let (file, seen, at) = models::place(&data_dir, &file)?;
            show(&file, seen.vocab, seen.context);
            println!("placed at   {}", at.display());
            Ok(())
        }
        ModelCommand::Announce {
            model,
            read_price,
            write_price,
            from_slot,
            send,
        } => {
            let facts = model.read()?;
            show(&facts.file, facts.vocab, facts.context);
            let connected = send.connect(Some(facts.context))?;
            let from_slot = match from_slot {
                Some(given) => given,
                None => picked_slot(&connected, facts.file.length)?,
            };
            if facts.bigger_models {
                let bigger = connected.ask(announce::read_bigger_models(&connected.client))?;
                if let Some(why) = announce::refused_at(bigger, from_slot) {
                    println!("warning     {why}");
                }
            }
            let announcement = facts.announcement(read_price, write_price, from_slot);
            connected.send(|authority| instruction::announce(authority, &announcement))?;
            println!("announced   from slot {from_slot}, at {read_price} lamports a word read and {write_price} a word written");
            Ok(())
        }
        ModelCommand::Upload {
            file,
            authority,
            to,
        } => {
            let authority = authority
                .map(|key| read_keypair(&key).context("--authority"))
                .transpose()?;
            let (file, seen, blob) = models::read(&file)?;
            show(&file, seen.vocab, seen.context);
            let token = std::env::var("NEURON_FOLLOW_TOKEN")
                .ok()
                .filter(|t| !t.is_empty());
            let runtime = tokio::runtime::Builder::new_multi_thread()
                .enable_all()
                .build()?;
            let there = runtime.block_on(upload::send(
                &to,
                token,
                authority.as_ref(),
                &file,
                &blob,
                upload::MAX_PIECE,
                |line| println!("{line}"),
            ))?;
            match there.status.as_str() {
                "live" => println!("live        on the chain already"),
                _ => println!(
                    "ready       the node has checked it: it goes live from slot {}",
                    there.from_slot
                ),
            }
            Ok(())
        }
        ModelCommand::Retract { model, send } => {
            let model = Pubkey::from_str(&model)
                .map_err(|_| anyhow::anyhow!("{model} isn't an address"))?;
            send.connect(None)?
                .send(|authority| instruction::retract(authority, &model))?;
            println!("taken back  {model}");
            Ok(())
        }
    }
}

fn facts_of_file(path: &std::path::Path) -> Result<Facts> {
    let (file, seen, blob) = models::read(path)?;
    Facts::of(file, &seen, &blob).map_err(|why| anyhow::anyhow!("{}: {why}", path.display()))
}

impl AnnouncedModel {
    fn read(&self) -> Result<Facts> {
        if let Some(file) = &self.file {
            return facts_of_file(file);
        }
        let path = self
            .facts
            .as_ref()
            .context("give the model's file, or its facts with --facts")?;
        let text =
            std::fs::read_to_string(path).with_context(|| format!("reading {}", path.display()))?;
        Facts::from_json(&text).map_err(|why| anyhow::anyhow!("{}: {why}", path.display()))
    }
}

fn picked_slot(connected: &Connected, length: u64) -> Result<u64> {
    let pace = connected
        .ask(announce::read_pace(&connected.client))
        .map_err(|why| {
            anyhow::anyhow!("can't tell how fast that chain makes blocks, so no slot was picked: {why:#}. Give one with --from-slot")
        })?;
    let picked = pace.pick(length);
    let mut at = neuron_node::date::utc(picked.at);
    at.truncate("YYYY-MM-DD HH:MM".len());
    println!(
        "goes live   from slot {}, about {at} UTC: {} from now at {:.2} slots a second",
        picked.slot,
        announce::lead_in_words(picked.lead),
        pace.slots_a_second
    );
    Ok(picked.slot)
}

struct Connected {
    client: RpcClient,
    authority: solana_keypair::Keypair,
    redactor: Redactor,
    runtime: tokio::runtime::Runtime,
}

impl SendArgs {
    fn connect(&self, context: Option<u32>) -> Result<Connected> {
        let connected = Connected {
            authority: read_keypair(&self.authority).context("--authority")?,
            client: RpcClient::new(self.rpc.clone()),
            redactor: Redactor::new([self.rpc.as_str()], []),
            runtime: tokio::runtime::Builder::new_multi_thread()
                .enable_all()
                .build()?,
        };
        let rules = connected.ask(async {
            let client = &connected.client;
            let account = client
                .get_account_with_commitment(&rules_address(), client.commitment())
                .await?;
            Ok(account.value.map(|a| Rules::of(&a.into())))
        })?;
        may_send(rules, &connected.authority.pubkey(), context).map_err(anyhow::Error::msg)?;
        Ok(connected)
    }
}

impl Connected {
    fn ask<T>(&self, asking: impl std::future::Future<Output = Result<T>>) -> Result<T> {
        self.runtime
            .block_on(asking)
            .map_err(|e| anyhow::anyhow!(self.redactor.redact(&format!("{e:#}"))))
    }

    fn send(&self, ix: impl Fn(&Pubkey) -> Instruction) -> Result<()> {
        let authority = &self.authority;
        let signature = self.ask(async {
            let blockhash = self.client.get_latest_blockhash().await?;
            let tx = Transaction::new_signed_with_payer(
                &[ix(&authority.pubkey())],
                Some(&authority.pubkey()),
                &[authority],
                blockhash,
            );
            Ok(self.client.send_and_confirm_transaction(&tx).await?)
        })?;
        println!("signature   {signature}");
        Ok(())
    }
}

fn may_send(
    rules: Option<Option<Rules>>,
    authority: &Pubkey,
    context: Option<u32>,
) -> std::result::Result<(), String> {
    let rules = rules
        .flatten()
        .ok_or("that chain doesn't have the model lane yet")?;
    match rules.authority {
        None => return Err(
            "no key can add models to that chain: its lane started without one, or it was given up"
                .into(),
        ),
        Some(key) if key != *authority => {
            return Err(format!(
                "the key that adds models to that chain is {key}, and --authority is {authority}"
            ))
        }
        Some(_) => {}
    }
    match context {
        Some(context) if context as u64 > rules.max_positions => Err(format!(
            "its context of {} tokens is more than one block's answers may hold on that chain ({}), so it could never go live: convert it \
             again with a shorter one (neuron-llm convert --ctx {})",
            context, rules.max_positions, rules.max_positions
        )),
        _ => Ok(()),
    }
}

fn replay(data_dir: PathBuf, lane: LaneArgs) -> Result<()> {
    let started = Instant::now();
    let mut count = 0u64;
    // The model lane's work: answers, the positions they read and wrote, the time their blocks
    // took, and the slowest of those blocks.
    let (mut answers, mut answer_time, mut slowest) =
        (0usize, Duration::ZERO, (Duration::ZERO, 0u64, 0u64));
    let mut last = Instant::now();
    let progress = |block: &neuron_sequencer::Block| {
        count += 1;
        let took = last.elapsed();
        last = Instant::now();
        if !block.lane.answers.is_empty() {
            let p: u64 = block.lane.answers.iter().map(|a| a.positions()).sum();
            answers += block.lane.answers.len();
            answer_time += took;
            if took > slowest.0 {
                slowest = (took, block.slot, p);
            }
        }
        if count % 10_000 == 0 {
            eprintln!("  ... slot {}", block.slot);
        }
    };
    // On a chain with the model lane, every recorded answer is run again on this machine's
    // engine (or trusted, with --trust-answers).
    let genesis = Genesis::load(&data_dir)?
        .ok_or_else(|| anyhow::anyhow!("{} has no genesis.json", data_dir.display()))?;
    let config = lane.apply(LaneConfig::default());
    let checking = match genesis.upgrades.model_lane {
        Some(_) if config.trust_answers => Some(Answers::Trust),
        Some(_) => Some(Answers::Run(Arc::new(Runner::new(
            &genesis, &data_dir, config,
        )?))),
        None => None,
    };
    let checked = matches!(checking, Some(Answers::Run(_)));
    let runner = match &checking {
        Some(Answers::Run(runner)) => Some(runner.clone()),
        _ => None,
    };
    // From genesis while the log has every block; once old blocks were pruned, from the
    // oldest snapshot (its accounts must hash to its state root) and every block after it.
    let first_logged = store::list_archives(&data_dir)?.first().map(|a| a.first);
    let result = match first_logged.filter(|&slot| slot > 1) {
        None => replay_data_dir_checking(&data_dir, None, None, checking, progress),
        Some(first) => {
            let oldest = snapshot::list(&data_dir)?
                .into_iter()
                .find(|(slot, _)| *slot + 1 >= first);
            let Some((slot, path)) = oldest else {
                bail!("the block log starts at slot {first} (older blocks were pruned) and no snapshot covers them")
            };
            println!(
                "the block log starts at slot {first}: replaying from the snapshot at slot {slot}"
            );
            replay_data_dir_from_checking(&data_dir, Snapshot::read(&path)?, checking, progress)
        }
    };
    match result {
        Ok(replayed) => {
            let tip = replayed.chain.tip();
            println!(
                "replayed {} blocks in {:.2?}: every blockhash and state root matches",
                replayed.blocks,
                started.elapsed()
            );
            if genesis.upgrades.model_lane.is_some() {
                let taken = runner.map(|r| r.taken_as_recorded()).unwrap_or_default();
                let run = replayed.chain.answers_run();
                match checked {
                    true => println!(
                        "{} answers ({} positions read and written) were run again and every one matches: \
                         {:.2?} in their blocks, the slowest slot {} ({} positions) in {:.2?}",
                        answers as u64 - run.taken,
                        run.positions,
                        answer_time,
                        slowest.1,
                        slowest.2,
                        slowest.0
                    ),
                    false => println!("{answers} answers were applied as recorded, NOT run again (--trust-answers)"),
                }
                if checked && !taken.is_empty() {
                    println!(
                        "{} of those answers were applied as recorded, NOT run again: they are of {}, which this machine doesn't run or has no room for",
                        run.taken,
                        taken.iter().map(|m| m.to_string()).collect::<Vec<_>>().join(", ")
                    );
                }
            }
            println!(
                "tip slot {} blockhash {} state root {}",
                tip.slot,
                tip.blockhash,
                hex::encode(tip.state_root)
            );
            if let Some(reason) = replayed.torn_tail {
                println!("note: the last line of blocks.jsonl is incomplete ({reason}); the node drops it on start");
            }
            Ok(())
        }
        Err(e) => {
            eprintln!("replay FAILED: {e:#}");
            std::process::exit(1);
        }
    }
}

/// Returns the exit code.
fn check_answer(args: CheckAnswerArgs) -> i32 {
    let checked = (|| {
        let conversation = Pubkey::from_str(&args.conversation)
            .map_err(|_| anyhow::anyhow!("{} isn't an address", args.conversation))?;
        let models_dir = match args.models_dir {
            Some(dir) => dir,
            None => PathBuf::from(
                std::env::var_os("HOME")
                    .context("no home folder to keep the model in: give --models-dir")?,
            )
            .join(".cache/neuron/models"),
        };
        let options = CheckOptions {
            from: args.from,
            token: std::env::var("NEURON_FOLLOW_TOKEN")
                .ok()
                .filter(|t| !t.is_empty()),
            conversation,
            slot: args.slot,
            model: args.model,
            models_dir,
            max_download_bytes: args.max_download_mb.saturating_mul(1 << 20),
            solana: (!args.no_solana).then_some(SolanaOptions {
                rpc_url: args.solana_rpc,
                chain_id: args.chain_id,
            }),
        };
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .context("starting")?;
        runtime.block_on(check_answer::check_answer(&options, |doing| {
            eprintln!("{doing}...")
        }))
    })();
    let c = match checked {
        Ok(c) => c,
        Err(CheckError::DoesNotHold(why)) => {
            println!("NOT SHOWN: {why}.\nWhat this node gives doesn't hold together, so it says nothing about the answer. Ask another node.");
            return 1;
        }
        Err(CheckError::Couldnt(e)) => {
            eprintln!("couldn't check it: {e:#}");
            return 2;
        }
    };
    let line = |name: &str, text: &str| {
        println!(
            "{name:<11} {}",
            text.trim().replace('\n', &format!("\n{:12}", ""))
        )
    };
    line("question", &c.question_text);
    line("answer", &c.answer_text);
    println!();
    line(
        "asked",
        &format!(
            "in block {}, of model {}",
            c.answer.request_slot, c.question.model
        ),
    );
    line(
        "answered",
        &format!(
            "in block {}: {} words (tokens), after {} in the conversation",
            c.slot,
            c.answer.tokens.len(),
            c.question.tokens.len()
        ),
    );
    line(
        "model",
        &format!(
            "{} is the file the chain names ({:.1} MB)",
            c.model_file.display(),
            c.model_bytes as f64 / 1e6
        ),
    );
    match &c.settled {
        Settled::OnSolana { chain_id, genesis, checkpoint, blocks } => {
            let later = match blocks {
                0 => "which is that block".into(),
                1 => "one block later".into(),
                n => format!("{n} blocks later"),
            };
            line("on Solana", &format!("the block leads to checkpoint {checkpoint} of chain id {chain_id}, {later} (genesis {genesis})"))
        }
        Settled::NotYet { chain_id, newest, .. } => {
            line("on Solana", &format!("not yet: the newest checkpoint of chain id {chain_id} is block {newest}. Check again when there is one after block {}", c.slot))
        }
        Settled::PostsNone => line("on Solana", "nothing: the node says its chain posts no checkpoints"),
        Settled::NotLooked => line("on Solana", "not looked for (--no-solana)"),
    }
    println!();
    let on_solana = matches!(c.settled, Settled::OnSolana { .. });
    match &c.wrong {
        None => println!(
            "RIGHT: the model writes this answer, word for word ({} words read in {:.1} s).",
            c.read,
            c.took.as_secs_f64()
        ),
        Some(why) => println!("WRONG: {why}."),
    }
    if !on_solana {
        println!("That the chain recorded this answer is the node's word: nothing on Solana shows it here.");
    }
    match (&c.wrong, &c.settled) {
        (Some(_), _) => 1,
        (None, Settled::OnSolana { .. } | Settled::NotLooked) => 0,
        (None, Settled::NotYet { .. } | Settled::PostsNone) => 3,
    }
}

fn load_genesis(args: &ChainArgs) -> Result<(Option<Config>, PathBuf, Genesis)> {
    let (config, data_dir) = args.load()?;
    let (genesis, created) = Genesis::load_or_create(
        &data_dir,
        config.as_ref().map(|c| &c.genesis),
        config.as_ref().map(|c| c.upgrades).unwrap_or_default(),
    )?;
    if created {
        eprintln!("created genesis in {}", data_dir.display());
    }
    Ok((config, data_dir, genesis))
}

fn print_info(args: ChainArgs) -> Result<()> {
    let (config, data_dir, genesis) = load_genesis(&args)?;
    let blockhash = genesis.blockhash()?;
    let root = genesis.state_root()?;
    println!("data dir            {}", data_dir.display());
    println!("genesis time        {}", genesis.genesis_time);
    println!(
        "genesis blockhash   hex {}  base58 {}",
        hex::encode(blockhash.to_bytes()),
        blockhash
    );
    println!(
        "genesis state root  hex {}  base58 {}",
        hex::encode(root),
        bs58::encode(root).into_string()
    );
    if let Some(faucet) = &genesis.faucet {
        println!("faucet              {faucet}");
    }
    match genesis.upgrades.post_quantum_keys {
        Some(0) => println!("post-quantum keys   from genesis"),
        Some(slot) => println!("post-quantum keys   from slot {slot}"),
        None => println!("post-quantum keys   off"),
    }
    println!(
        "big models          {}",
        if genesis.upgrades.big_models.is_some() {
            "from genesis"
        } else {
            "off"
        }
    );
    println!(
        "wide models         {}",
        if genesis.upgrades.wide_models.is_some() {
            "from genesis"
        } else {
            "off"
        }
    );
    match genesis.upgrades.model_lane {
        Some(0) => println!("model lane          from genesis"),
        Some(slot) => println!("model lane          from slot {slot}"),
        None => println!("model lane          off"),
    }
    if let Some(lane) = &genesis.lane {
        println!(
            "  models added by   {}",
            lane.authority
                .as_deref()
                .unwrap_or("nobody: the lane started without an authority")
        );
    }
    if let Some(s) = config.as_ref().and_then(|c| c.settlement.as_ref()) {
        println!("settlement program  {}", settlement::PROGRAM_ID);
        println!(
            "rollup state (PDA)  {} (chain_id {})",
            rollup_pda(s.chain_id).0,
            s.chain_id
        );
        if config.as_ref().is_some_and(|c| c.bridge.is_some()) {
            println!("bridge program      {}", bridge::PROGRAM_ID);
            println!("bridge (Solana)     {}", bridge::bridge_pda(s.chain_id));
            println!(
                "rollup bridge       {}",
                bridge::rollup_bridge_pda(s.chain_id)
            );
        }
    }
    Ok(())
}

fn init_settlement(args: ChainArgs, admin: PathBuf, given: Option<(String, String)>) -> Result<()> {
    let (genesis_blockhash, genesis_root, config) = match given {
        Some((hash, root)) => {
            let config = args.config.as_deref().map(Config::load).transpose()?;
            let hash =
                Hash::from_str(&hash).with_context(|| format!("--genesis-blockhash {hash}"))?;
            (
                hash,
                neuron_node::util::parse_hex32(&root).context("--genesis-state-root")?,
                config,
            )
        }
        None => {
            let (config, _, genesis) = load_genesis(&args)?;
            (genesis.blockhash()?, genesis.state_root()?, config)
        }
    };
    let config = config.context("init-settlement needs --config with a [settlement] section")?;
    let s = config
        .settlement
        .context("the config has no [settlement] section")?;
    let admin = read_keypair(&admin)?;
    let sequencer = read_keypair(&s.sequencer_keypair)?.pubkey();

    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    runtime.block_on(async {
        let settlement = Settlement::new(&s);
        if let Some(state) = settlement.fetch_state().await? {
            println!(
                "rollup {} (chain_id {}) is already initialized: sequencer {}, {} checkpoints, latest slot {}",
                settlement.rollup, s.chain_id, state.sequencer, state.checkpoint_count, state.latest_slot
            );
            if state.genesis_blockhash != genesis_blockhash.to_bytes() {
                bail!(
                    "its genesis blockhash {} is not this chain's {}",
                    Hash::new_from_array(state.genesis_blockhash),
                    genesis_blockhash
                );
            }
            return Ok(());
        }
        match settlement.initialize(&admin, &sequencer, genesis_blockhash.to_bytes(), genesis_root).await {
            Ok(signature) => {
                println!("initialized rollup {} (chain_id {})", settlement.rollup, s.chain_id);
                println!("  sequencer {sequencer}, admin {}", admin.pubkey());
                println!("  genesis blockhash {genesis_blockhash}, state root {}", hex::encode(genesis_root));
                println!("  signature {signature}");
                Ok(())
            }
            Err(e) => {
                let e = settlement.redact(&e);
                error!("initialize failed: {e}");
                bail!("initialize failed: {e}")
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_announcement_that_could_not_work_is_refused_before_it_is_sent() {
        let (key, other) = (Pubkey::new_unique(), Pubkey::new_unique());
        let rules = |authority| {
            Some(Some(Rules {
                expiry_slots: 1,
                max_positions: 4_096,
                authority,
            }))
        };
        assert_eq!(may_send(rules(Some(key)), &key, None), Ok(()));
        assert_eq!(may_send(rules(Some(key)), &key, Some(4_096)), Ok(()));
        for (refused, says) in [
            (may_send(None, &key, None), "doesn't have the model lane"),
            (
                may_send(Some(None), &key, None),
                "doesn't have the model lane",
            ),
            (may_send(rules(None), &key, None), "no key can add models"),
            (
                may_send(rules(Some(key)), &other, None),
                "the key that adds models to that chain is",
            ),
            (
                may_send(rules(Some(key)), &key, Some(4_097)),
                "could never go live",
            ),
        ] {
            assert!(
                refused.as_ref().is_err_and(|e| e.contains(says)),
                "{refused:?}"
            );
        }
    }
}
