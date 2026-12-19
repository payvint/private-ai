# Per-model prompt sets (eval only)

These are teaching sets. With no flag, `scripts/eval-intake.ts` runs the code's own prompts, so the eval tests what the service runs. `--long` uses a model's `<model>.json` (config `eval.models` → `prompts`), `--small` its `small/<model>.json` (`smallPrompts`), and `--prompts <file>` any file. A set replaces the router's and the weight reader's rules only; the food reader keeps its own. The production prompts in `src/` are not changed. `original.json` is a copy of the code's prompts from before the model operating fixes, kept for comparison. Synthetic cases only.

Cap for these runs: `--max-tokens 2048`, `--temperature 0`. "Tokens" = output plus reasoning tokens of all calls in the case (ollama's eval count).

| Model | Final prompt | Reasoning setting | Result on the case it failed | Tokens |
|---|---|---|---|---|
| Ornith 35B | original (no file) | low | passes (round 0 at 2048) | 1935 |
| LFM2.5 8B | original (no file) | low | passes (round 0 at 2048) | 1764 |
| Flint v1.1 | flint.json | low | passes (round 2) | 1072 |
| Nemotron 30B | nemo.json | off | passes (round 3 final check) | 69 |
| LFM2.5 24B | lfm24.json | low | fails after 3 rounds: router keeps re-checking its JSON, no reply inside 2048 | 4096 |
| LFM3 1.7B | lfm3.json | off | fails after 3 rounds: reader quotes the context line ("The person has no weight logged yet.") instead of the words | 206 |
| Gemma 4 26B | gemma26.json | none (not supported) | fails after 3 rounds: reasoning fills the 2048 cap before any reply | 4096 |
| Inkling-2-Mini (Unsloth) | none | - | not a prompt problem: empty output even for "Say hello"; llama.cpp needs --jinja and also returns nothing | - |
| gpt-oss 20B | not taught (as asked) | low | - | - |

Findings the rounds showed:
1. The rules say "the text between the two --- lines", but the built context has no --- lines. Models searched for them.
2. The output field names were only in the schema, not in the prompt. Models guessed them and reasoned about the guess. Example shapes in the prompt fixed this.
3. A value must be written as in the words; one model wrote 70.00000000000001, which the code rejects.
4. Several models re-check their JSON until the cap, so the reply is never written.

## Small prompt sets (`small/`), teaching runs

Each set is under 400 tokens per part (about 190 for the router, 170 for the reader, estimated at 4 characters per token). The settings per model are in `config.json` under `eval`. Inkling was skipped. Output and reasoning tokens are ollama's eval count for the case, and tok/s is the output rate over the final run.

| Model | Result | Runs | Final tokens | tok/s |
|---|---|---|---|---|
| Ornith 35B | pass | 4 | 2176 | 38.2 |
| gpt-oss 20B | pass | 5 | 181 | 29.3 |
| LFM2.5 8B | pass | 3 | 2058 | 79.0 |
| Llama 3.2 3B | pass | 4 | 128 | 45.4 |
| Nemotron 30B | pass (reasoning off) | 4 | 115 | 31.4 |
| LFM3 1.7B | pass (reasoning off) | 3 | 94 | 77.6 |
| LFM2.5 24B | pass | 5 | 3223 | 52.4 |
| Flint v1.1 | fail after 5 runs: the reader's reasoning loops on how to write the value | 5 | 4228 | 38.5 |
| Gemma 4 26B | fail after 5 runs: the router's reasoning loops on the food split | 5 | 4096 | 28.2 |

Notes from the teaching:
1. The example values were 70.2 in the prompt, and models copied them into their answers. The examples now use 65.
2. Models copied the notes above Input: as if they were the words. The rules now say to quote only the words after Input:.
3. Several models returned sure false with no alternatives. The rules now say to return sure true otherwise.
4. Two weights in one message: gpt-oss split them into two weight parts, and each reader logged one. The router now keeps them as one part.
