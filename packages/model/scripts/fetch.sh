#!/bin/sh
# Downloads the models (karpathy/tinyllamas stories260K and stories15M, MIT license; with
# NEURON_FETCH_SMOLLM2=1 also SmolLM2-360M-Instruct, with NEURON_FETCH_SMOLLM2_1_7B=1
# SmolLM2-1.7B-Instruct, with NEURON_FETCH_QWEN3_1_7B=1 Qwen3-1.7B and with
# NEURON_FETCH_QWEN3_4B=1 Qwen3-4B-Instruct-2507, all Apache-2.0), their
# tokenizers (with NEURON_FETCH_QWEN3_8B=tokenizer Qwen3-8B's alone), and the scorecard's held-out stories, and checks each SHA-256 so everyone converts
# and scores the exact same files.
#
# stories15M's 32,000-token vocabulary (tokenizer.bin, from karpathy/llama2.c) is the
# Llama 2 tokenizer, which Meta licenses separately from the MIT model weights.
# TinyStories-valid.txt is the official validation split of roneneldan/TinyStories
# (CDLA-Sharing-1.0), stories the models weren't trained on.
set -eu
dir="$(cd "$(dirname "$0")/.." && pwd)/weights"
base="https://huggingface.co/karpathy/tinyllamas/resolve/main/stories260K"
mkdir -p "$dir"
fetch() {
  name="$1"; want="$2"; url="${3:-$base/$name}"
  if [ ! -f "$dir/$name" ]; then
    echo "downloading $name"
    curl -fsSL --retry 5 --retry-all-errors --retry-max-time 600 --max-time "${4:-600}" -o "$dir/$name.part" "$url"
    mv "$dir/$name.part" "$dir/$name"
  fi
  got="$(shasum -a 256 "$dir/$name" | cut -d' ' -f1)"
  if [ "$got" != "$want" ]; then
    echo "$name: sha256 $got, expected $want" >&2
    exit 1
  fi
  echo "$name ok"
}
fetch stories260K.bin b0a507e7ad0f626624f17112325e66691f9076d622e1d3274d103d00299f2696
fetch tok512.bin 037cb335abb25d1fa9e8ecae30ed2a3a8ace9302862ebcdc05d51a6bbb10c312
fetch stories15M.bin cd590644d963867a2b6e5a1107f51fad663c41d79c149fbecbbb1f95fa81f49a https://huggingface.co/karpathy/tinyllamas/resolve/main/stories15M.bin
fetch tokenizer.bin 50a52ef822ee9e83de5ce9d0be0a025a773d019437f58b5ff9dcafb063ece361 https://raw.githubusercontent.com/karpathy/llama2.c/master/tokenizer.bin
# SmolLM2-360M-Instruct (Hugging Face, Apache-2.0), the chat model the live characters run on,
# at a pinned revision. It's 724 MB, so only with NEURON_FETCH_SMOLLM2=1 (the terminal's image
# sets it). Convert it with `neuron-llm convert --hf smollm2-360m-instruct --ctx 2048`.
if [ "${NEURON_FETCH_SMOLLM2:-0}" = "1" ]; then
  hf="https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct/resolve/a10cc1512eabd3dde888204e902eca88bddb4951"
  mkdir -p "$dir/smollm2-360m-instruct"
  fetch smollm2-360m-instruct/config.json 224f72354f10d617a359cc82ad15a3c96e866b9b2ffadb81997eeea9e88e22ee "$hf/config.json"
  fetch smollm2-360m-instruct/tokenizer.json 9ca9acddb6525a194ec8ac7a87f24fbba7232a9a15ffa1af0c1224fcd888e47c "$hf/tokenizer.json"
  fetch smollm2-360m-instruct/model.safetensors e6bffe7435d7ddc10fd3b9a9efd429dafbacb1cb17015fb5562664e7532bf86e "$hf/model.safetensors"
fi
# SmolLM2-1.7B-Instruct (Hugging Face, Apache-2.0) at a pinned revision. It's 3.4 GB, so only
# with NEURON_FETCH_SMOLLM2_1_7B=1 (an hour is allowed for it). Its layers are 67 MB each, so it
# needs a chain with room for big models (apps/chain/README.md). Convert it with
# `neuron-llm convert --hf smollm2-1.7b-instruct --ctx 2048`.
if [ "${NEURON_FETCH_SMOLLM2_1_7B:-0}" = "1" ]; then
  hf="https://huggingface.co/HuggingFaceTB/SmolLM2-1.7B-Instruct/resolve/31b70e2e869a7173562077fd711b654946d38674"
  mkdir -p "$dir/smollm2-1.7b-instruct"
  fetch smollm2-1.7b-instruct/config.json 994f50b16abb4ae00880baefe03c10260b5bd608d2bf586f7056ca05a534feea "$hf/config.json"
  fetch smollm2-1.7b-instruct/tokenizer.json 9ca9acddb6525a194ec8ac7a87f24fbba7232a9a15ffa1af0c1224fcd888e47c "$hf/tokenizer.json"
  fetch smollm2-1.7b-instruct/model.safetensors f55217be716b6a997b97b9d8d7eb6fad02e00858f5010ec24f64603c3a98a0e8 "$hf/model.safetensors" 3600
fi
# Qwen3-1.7B (Qwen, Apache-2.0; its LICENSE comes with it) at a pinned revision. It's 4.1 GB in
# two files, so only with NEURON_FETCH_QWEN3_1_7B=1 (an hour is allowed for each). Its shape
# (heads of their own size, a norm on each head's query and key, 151,936 tokens) needs a chain
# with room for big and wide models (apps/chain/README.md). Convert it with
# `neuron-llm convert --hf qwen3-1.7b --ctx 2048`.
if [ "${NEURON_FETCH_QWEN3_1_7B:-0}" = "1" ]; then
  hf="https://huggingface.co/Qwen/Qwen3-1.7B/resolve/70d244cc86ccca08cf5af4e1e306ecf908b1ad5e"
  mkdir -p "$dir/qwen3-1.7b"
  fetch qwen3-1.7b/LICENSE 832dd9e00a68dd83b3c3fb9f5588dad7dcf337a0db50f7d9483f310cd292e92e "$hf/LICENSE"
  fetch qwen3-1.7b/config.json 1ddb5b89ebc90dcb417a45c213d818577e65976454d29385c8f6140771d95197 "$hf/config.json"
  fetch qwen3-1.7b/generation_config.json 2325da0f15bb848e018c5ae071b7943332e9f871d6b60e2ed22ca97d4cb993d2 "$hf/generation_config.json"
  fetch qwen3-1.7b/tokenizer.json aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4 "$hf/tokenizer.json"
  fetch qwen3-1.7b/tokenizer_config.json d5d09f07b48c3086c508b30d1c9114bd1189145b74e982a265350c923acd8101 "$hf/tokenizer_config.json"
  fetch qwen3-1.7b/model.safetensors.index.json 0d660e94b165eb912669a5249dff44b83188c4777a07ddb9611fb78d91b0578d "$hf/model.safetensors.index.json"
  fetch qwen3-1.7b/model-00001-of-00002.safetensors 169ad53ec313c3a34b06c0809216e4fc072cce444a5d4ff2b59690d064130ed5 "$hf/model-00001-of-00002.safetensors" 3600
  fetch qwen3-1.7b/model-00002-of-00002.safetensors 912becff8d60672aa8628ef08c05898d9adf17c2ad4ae3caf99b065622fdeff9 "$hf/model-00002-of-00002.safetensors" 3600
fi
# Qwen3-4B-Instruct-2507 (Qwen, Apache-2.0; its LICENSE comes with it) at a pinned revision: the
# 4B that answers without thinking first. It's 8 GB in three files, so only with
# NEURON_FETCH_QWEN3_4B=1 (an hour is allowed for each). Like Qwen3-1.7B it needs a chain with room
# for big and wide models. Convert it with `neuron-llm convert --hf qwen3-4b-instruct-2507 --ctx 2048`.
# NEURON_FETCH_QWEN3_4B=tokenizer fetches its tokenizer and config and leaves the weights: what
# the terminal's driver needs of a model the chain already holds.
if [ "${NEURON_FETCH_QWEN3_4B:-0}" = "1" ] || [ "${NEURON_FETCH_QWEN3_4B:-0}" = "tokenizer" ]; then
  hf="https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507/resolve/cdbee75f17c01a7cc42f958dc650907174af0554"
  mkdir -p "$dir/qwen3-4b-instruct-2507"
  fetch qwen3-4b-instruct-2507/LICENSE 832dd9e00a68dd83b3c3fb9f5588dad7dcf337a0db50f7d9483f310cd292e92e "$hf/LICENSE"
  fetch qwen3-4b-instruct-2507/config.json 5beea1a4a34c62782bfb2f911c606741a3bab8f92d80a118fa053c28af12e8ba "$hf/config.json"
  fetch qwen3-4b-instruct-2507/generation_config.json 835fffe355c9438e7a25be099b3fccaa98350b83451f9fd2d99512e74f1ade48 "$hf/generation_config.json"
  fetch qwen3-4b-instruct-2507/tokenizer.json aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4 "$hf/tokenizer.json"
  fetch qwen3-4b-instruct-2507/tokenizer_config.json a62ff0a2472a0fa1b8eaabcb57c59b58afa42a22831dc141400b6e0cf2b65ce3 "$hf/tokenizer_config.json"
  if [ "$NEURON_FETCH_QWEN3_4B" = "1" ]; then
    fetch qwen3-4b-instruct-2507/model.safetensors.index.json d6c42883a895dfef5b0080ed2116a1bcd764f558406b98923d675978a1abf29c "$hf/model.safetensors.index.json"
    fetch qwen3-4b-instruct-2507/model-00001-of-00003.safetensors 75311d91bb08cf0b882913da464a1e722a31fb44db35208663487efb7a3d8ed6 "$hf/model-00001-of-00003.safetensors" 3600
    fetch qwen3-4b-instruct-2507/model-00002-of-00003.safetensors 0b48adbb1f60e901153d91907ba11ce63bd4b8b584482e730f48808d055dfba1 "$hf/model-00002-of-00003.safetensors" 3600
    fetch qwen3-4b-instruct-2507/model-00003-of-00003.safetensors 7dd39ccca5e4de123c74c14af44c9bf2eb75df33b4614382af0134528e060d5d "$hf/model-00003-of-00003.safetensors" 3600
  fi
fi
# Qwen3-8B's tokenizer and config (Qwen, Apache-2.0; its LICENSE comes with it) at a pinned
# revision, with NEURON_FETCH_QWEN3_8B=tokenizer: what the terminal's driver needs to talk to
# Qwen3-8B, 14B or 32B once the chain holds it. The three have the same tokenizer and chat
# format (tokenizer.json and tokenizer_config.json are the same bytes), so this one serves all of
# them. Their weights aren't fetched here.
if [ "${NEURON_FETCH_QWEN3_8B:-0}" = "tokenizer" ]; then
  hf="https://huggingface.co/Qwen/Qwen3-8B/resolve/b968826d9c46dd6066d109eabc6255188de91218"
  mkdir -p "$dir/qwen3-8b"
  fetch qwen3-8b/LICENSE 832dd9e00a68dd83b3c3fb9f5588dad7dcf337a0db50f7d9483f310cd292e92e "$hf/LICENSE"
  fetch qwen3-8b/config.json f7c4eadfbbf522470667b797a3c89be2524832d2d599797248dc304fff447c30 "$hf/config.json"
  fetch qwen3-8b/generation_config.json 2325da0f15bb848e018c5ae071b7943332e9f871d6b60e2ed22ca97d4cb993d2 "$hf/generation_config.json"
  fetch qwen3-8b/tokenizer.json aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4 "$hf/tokenizer.json"
  fetch qwen3-8b/tokenizer_config.json d5d09f07b48c3086c508b30d1c9114bd1189145b74e982a265350c923acd8101 "$hf/tokenizer_config.json"
fi
# Satoshi (Indian Type Foundry), the site's typeface, for the pictures of readers' characters
# (apps/api/profile/picture-files.ts): only with NEURON_FETCH_FONTS=1 (the terminal's image sets it). The site
# loads it from Fontshare and so does this; the files aren't in the repo. If Fontshare is away
# or a file changed, this says so and carries on: the story runs without the pictures.
if [ "${NEURON_FETCH_FONTS:-0}" = "1" ]; then
  mkdir -p "$dir/fonts"
  font() {
    (fetch "fonts/$1" "$2" "https://cdn.fontshare.com/wf/$3.ttf" 60) || {
      rm -f "$dir/fonts/$1" "$dir/fonts/$1.part"
      echo "fonts/$1 wasn't fetched: no pictures of readers' characters" >&2
    }
  }
  font Satoshi-Medium.ttf 7130cef67527f498ea04f7b822e7efcd91d5c7d6ee6b105a8097a736ce70b04e P2LQKHE6KA6ZP4AAGN72KDWMHH6ZH3TA/ZC32TK2P7FPS5GFTL46EU6KQJA24ZYDB/7AHDUZ4A7LFLVFUIFSARGIWCRQJHISQP
  font Satoshi-Bold.ttf 2c122eabbdcfd48c61579076f5089d3d84dda9768a6d9567a068c63cc2eef9e1 LAFFD4SDUCDVQEXFPDC7C53EQ4ZELWQI/PXCT3G6LO6ICM5I3NTYENYPWJAECAWDD/GHM6WVH6MILNYOOCXHXB5GTSGNTMGXZR
fi
# Only the scorecard (neuron-llm eval) reads these; NEURON_FETCH_SCORECARD=0 skips them.
if [ "${NEURON_FETCH_SCORECARD:-1}" != "0" ]; then
  fetch TinyStories-valid.txt 94e431816c4cce81ff71e4408ff8d3bda9a42e8d2663986697c3954288cb38b4 https://huggingface.co/datasets/roneneldan/TinyStories/resolve/main/TinyStories-valid.txt
fi
